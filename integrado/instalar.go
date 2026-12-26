// Instalador por usuario. No ejecuta un gestor de paquetes ni inicia servicios.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

const version = "1.6.0" // igual que en extension/manifest.json

var hostSHA string
var paqueteSHA string // huella de contenido.json, fijada al compilar
var navegadores = map[string][2]string{
	"chrome": {"Google/Chrome", "google-chrome"}, "chromium": {"Chromium", "chromium"},
	"brave":              {"BraveSoftware/Brave-Browser", "BraveSoftware/Brave-Browser"},
	"edge":               {"Microsoft Edge", "microsoft-edge"},
	"chrome-for-testing": {"Google/ChromeForTesting", "google-chrome-for-testing"},
}

var numeroVersion = regexp.MustCompile(`^[0-9]{1,4}(\.[0-9]{1,4}){2}$`)

type registro struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Type        string   `json:"type"`
	Path        string   `json:"path"`
	Allowed     []string `json:"allowed_origins"`
}

func regular(p string) error {
	fi, e := os.Lstat(p)
	if e != nil {
		return e
	}
	if !fi.Mode().IsRegular() {
		return errors.New("archivo no válido")
	}
	return nil
}
func privado(p string) error {
	if e := os.MkdirAll(p, 0700); e != nil {
		return e
	}
	fi, e := os.Lstat(p)
	if e != nil || !fi.IsDir() || fi.Mode().Perm()&0077 != 0 {
		return fmt.Errorf("se necesita una carpeta privada en %s", p)
	}
	return nil
}
func hashArchivo(p string) (string, error) {
	if e := regular(p); e != nil {
		return "", e
	}
	f, e := os.Open(p)
	if e != nil {
		return "", e
	}
	defer f.Close()
	h := sha256.New()
	if _, e = io.Copy(h, f); e != nil {
		return "", e
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
func guardar(p string, b []byte, modo os.FileMode) error {
	f, e := os.CreateTemp(filepath.Dir(p), ".centinela-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Chmod(modo)
	}
	if e == nil {
		e = f.Sync()
	}
	if err := f.Close(); e == nil {
		e = err
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), p)
}
func inventario(root string) (map[string]string, []byte, error) {
	p := filepath.Join(root, "contenido.json")
	if e := regular(p); e != nil {
		return nil, nil, e
	}
	raw, e := os.ReadFile(p)
	var m map[string]string
	if e != nil || sha(raw) != paqueteSHA || json.Unmarshal(raw, &m) != nil || m["extension/manifest.json"] == "" || m["motor/bin/clamscan"] == "" || m["motor/bin/freshclam"] == "" {
		return nil, nil, errors.New("no coincide el inventario de Centinela")
	}
	for n, h := range m {
		if !hexSHA.MatchString(h) || !filepath.IsLocal(n) || filepath.Clean(n) != n || !(strings.HasPrefix(n, "extension/") || strings.HasPrefix(n, "motor/")) {
			return nil, nil, errors.New("entrada no válida")
		}
	}
	return m, raw, nil
}
func verificarMotor(root string) error {
	inv, _, e := inventario(root)
	if e != nil {
		return e
	}
	n := 0
	e = filepath.WalkDir(filepath.Join(root, "motor"), func(p string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if d.IsDir() {
			return nil
		}
		if runtime.GOOS == "darwin" && d.Name() == ".DS_Store" && d.Type().IsRegular() {
			return regular(p)
		}
		key, e := filepath.Rel(root, p)
		if e != nil {
			return e
		}
		h, e := hashArchivo(p)
		if e != nil || h != inv[key] {
			return errors.New("el motor local ha cambiado")
		}
		n++
		return nil
	})
	if e != nil {
		return e
	}
	if n != 5 {
		return errors.New("faltan componentes del motor")
	}
	return nil
}
func registroDir(conf, app string) (string, error) {
	v, ok := navegadores[app]
	if !ok {
		return "", errors.New("navegador no compatible")
	}
	dir := v[1]
	if runtime.GOOS == "darwin" {
		dir = v[0]
	}
	return filepath.Join(conf, dir, "NativeMessagingHosts", nombre+".json"), nil
}

// Lo que escribe la versión v de Centinela para vincular un navegador.
func registroDe(base, v string) []byte {
	b, _ := json.MarshalIndent(registro{nombre, "Centinela · ClamAV", "stdio", filepath.Join(base, v, "centinela"), []string{origen}}, "", "  ")
	return b
}

// Un registro es de Centinela si es, letra por letra, el que escribiría alguna
// de sus versiones en esta cuenta. Cualquier otro se respeta y no se toca.
func registroPropio(actual []byte, base string) bool {
	var r registro
	if json.Unmarshal(actual, &r) != nil {
		return false
	}
	v := filepath.Base(filepath.Dir(r.Path))
	return numeroVersion.MatchString(v) && bytes.Equal(actual, registroDe(base, v))
}
func instalar(conf, app, src, ejecutable string, quitar bool) (string, error) {
	if !filepath.IsAbs(conf) || strings.ContainsAny(conf, "\n\r") {
		return "", errors.New("ruta no válida")
	}
	reg, e := registroDir(conf, app)
	if e != nil {
		return "", e
	}
	base := filepath.Join(conf, "Centinela", "Integrado")
	raiz := filepath.Join(base, version)
	host := filepath.Join(raiz, "centinela")
	ext := filepath.Join(raiz, "extension")
	b := registroDe(base, version)
	var actual []byte
	existe := false
	if e = regular(reg); e == nil {
		actual, e = os.ReadFile(reg)
		if e != nil || !registroPropio(actual, base) {
			return "", errors.New("se conserva un registro diferente que ya existía")
		}
		existe = true
	} else if !os.IsNotExist(e) {
		return "", e
	}
	if quitar {
		if !existe {
			return "", errors.New("este navegador no está vinculado")
		}
		return base, os.Remove(reg)
	}
	inv, raw, e := inventario(src)
	if e != nil {
		return "", e
	}
	if e = privado(base); e != nil {
		return "", e
	}
	if e = privado(filepath.Dir(base)); e != nil {
		return "", e
	}
	aux, e := os.MkdirTemp(base, ".instalar-")
	if e != nil {
		return "", e
	}
	defer os.RemoveAll(aux)
	if e = guardar(filepath.Join(aux, "contenido.json"), raw, 0600); e != nil {
		return "", e
	}
	for n, h := range inv {
		p := filepath.Join(src, n)
		q := filepath.Join(aux, n)
		if e = regular(p); e != nil {
			return "", e
		}
		datos, err := os.ReadFile(p)
		if err != nil || sha(datos) != h {
			return "", fmt.Errorf("no coincide la huella de %s", n)
		}
		if e = privado(filepath.Dir(q)); e != nil {
			return "", e
		}
		modo := os.FileMode(0600)
		if strings.HasPrefix(n, "motor/") {
			modo = 0700
		}
		if e = guardar(q, datos, modo); e != nil {
			return "", e
		}
	}
	if runtime.GOOS == "darwin" {
		ejecutable = filepath.Join(src, "anfitrion")
	}
	self, e := os.ReadFile(ejecutable)
	if runtime.GOOS == "darwin" && sha(self) != hostSHA {
		return "", errors.New("el conector ha cambiado")
	}
	if e != nil {
		return "", e
	}
	if e = guardar(filepath.Join(aux, "centinela"), self, 0700); e != nil {
		return "", e
	}
	if e = verificarMotor(aux); e != nil {
		return "", e
	}
	m, e := motorLocal(aux)
	if e != nil {
		return "", e
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	if m.estado(ctx).Motor != motorVersion {
		return "", errors.New("ClamAV no pudo iniciarse en este equipo")
	}
	confPrueba := filepath.Join(aux, "prueba.conf")
	if e = guardar(confPrueba, []byte(freshConf), 0600); e != nil {
		return "", e
	}
	z, err := m.proceso(ctx, "freshclam", "--config-file="+confPrueba, "--datadir="+m.db, "--version").Output()
	if e = os.Remove(confPrueba); e != nil {
		return "", e
	}
	if err != nil || !strings.HasPrefix(string(z), "ClamAV "+motorVersion) {
		return "", errors.New("FreshClam no pudo iniciarse")
	}
	if info, err := os.Lstat(raiz); err == nil {
		if !info.IsDir() || info.Mode().Perm()&0077 != 0 {
			return "", errors.New("carpeta de destino no válida")
		}
		// Permitir vincular otro navegador sin tocar una instalación distinta.
		for n, h := range inv {
			if v, err := hashArchivo(filepath.Join(raiz, n)); err != nil || v != h {
				return "", errors.New("ya existe una instalación distinta. Conserva una copia antes de reemplazarla")
			}
		}
		if v, err := hashArchivo(host); err != nil || v != sha(self) || verificarMotor(raiz) != nil {
			return "", errors.New("se conserva el motor ya instalado porque es diferente")
		}
	} else if !os.IsNotExist(err) {
		return "", err
	} else if e = os.Rename(aux, raiz); e != nil {
		return "", e
	}
	if existe {
		// Venía de otra versión: el navegador pasa a usar esta. La carpeta
		// anterior se queda, porque otro navegador puede seguir usándola.
		if !bytes.Equal(actual, b) {
			if e = guardar(reg, b, 0600); e != nil {
				return "", e
			}
		}
	} else {
		if e = os.MkdirAll(filepath.Dir(reg), 0700); e != nil {
			return "", e
		}
		f, err := os.OpenFile(reg, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			return "", err
		}
		_, e = f.Write(b)
		if err = f.Close(); e == nil {
			e = err
		}
		if e != nil {
			os.Remove(reg)
			return "", e
		}
	}
	return ext, nil
}
