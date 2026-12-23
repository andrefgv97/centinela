// Centinela. Motor local empaquetado. Solo actualizar() puede usar Internet.
// Cada invocación recibe una sola operación, sin rutas ni opciones externas.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const motorVersion = "1.4.7"
const maxBytes = 64 << 20
const freshConf = "DatabaseMirror database.clamav.net\nTestDatabases yes\nScriptedUpdates yes\nBytecode yes\nMaxAttempts 2\n"

var archivosDB = []string{"daily", "main", "bytecode"}
var codigo = regexp.MustCompile(`(?m)^stdin: ([A-Za-z0-9_:.@+/-]{1,160}) FOUND$`)
var eicar = regexp.MustCompile(`(?i)^(?:(?:Win|Clamav)\.Test\.)?Eicar(?:[-._][\w.-]+)?$`)
var conocidas = regexp.MustCompile(`(?m)^Known viruses: [1-9][0-9]*$`)

type resultado struct {
	Version int    `json:"version,omitempty"`
	Estado  string `json:"estado"`
	Motor   string `json:"motor,omitempty"`
	Firmas  int    `json:"firmas,omitempty"`
	Fecha   int64  `json:"fecha,omitempty"`
	Huella  string `json:"huella,omitempty"`
	Firma   string `json:"firma,omitempty"`
}
type motor struct{ ruta, db string }

func (m motor) proceso(ctx context.Context, nombre string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, filepath.Join(m.ruta, "bin", nombre), args...)
	cmd.Env = []string{"TZ=UTC", "LC_ALL=C", "PATH=/usr/bin:/bin", "HOME=" + filepath.Dir(m.db)}
	if runtime.GOOS == "linux" {
		cmd.Env = append(cmd.Env, "LD_LIBRARY_PATH="+filepath.Join(m.ruta, "lib"))
		// Certificados del sistema. Respeta la CA corporativa del usuario al actualizar.
		if nombre == "freshclam" {
			for _, k := range []string{"CURL_CA_BUNDLE", "SSL_CERT_FILE"} {
				if v := os.Getenv(k); filepath.IsAbs(v) {
					cmd.Env = append(cmd.Env, "CURL_CA_BUNDLE="+v)
					break
				}
			}
		}
	}
	if nombre == "freshclam" {
		for _, key := range []string{"HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy"} {
			if v := os.Getenv(key); v != "" {
				cmd.Env = append(cmd.Env, key+"="+v)
			}
		}
	}
	cmd.Dir = m.db
	cmd.WaitDelay = 3 * time.Second
	return cmd
}
func datosVersion(s string, ahora time.Time) resultado {
	r := resultado{Version: 2, Estado: "error"}
	partes := strings.Split(strings.TrimSpace(s), "/")
	if partes[0] != "ClamAV "+motorVersion {
		return r
	}
	r.Motor = motorVersion
	if len(partes) == 1 {
		r.Estado = "ausente"
		return r
	}
	if len(partes) != 3 {
		return r
	}
	n, e := strconv.Atoi(partes[1])
	if e != nil || n < 1 {
		return r
	}
	t, e := time.ParseInLocation("Mon Jan _2 15:04:05 2006", partes[2], time.UTC)
	if e != nil || t.Unix() <= 0 {
		return r
	}
	r.Firmas = n
	r.Fecha = t.Unix()
	r.Estado = "vigente"
	if t.After(ahora.Add(time.Hour)) || ahora.Sub(t) > 7*24*time.Hour {
		r.Estado = "actualizar"
	}
	return r
}

// Un único archivo regular por componente. No se seleccionan bases auxiliares.
func (m motor) bases() ([]string, error) {
	var lista []string
	for _, nombre := range archivosDB {
		ruta := ""
		for _, ext := range []string{".cvd", ".cld"} {
			p := filepath.Join(m.db, nombre+ext)
			info, e := os.Lstat(p)
			if errors.Is(e, os.ErrNotExist) {
				continue
			}
			if e != nil || !info.Mode().IsRegular() || info.Size() < 512 || ruta != "" {
				return nil, errors.New("base inválida")
			}
			ruta = p
		}
		if ruta == "" {
			return nil, os.ErrNotExist
		}
		lista = append(lista, ruta)
	}
	return lista, nil
}

// La huella de la última descarga validada evita tratar bases truncadas o
// cambiadas entre dos ejecuciones como una revisión completa.
func (m motor) sello() ([]byte, error) {
	paths, e := m.bases()
	if e != nil {
		return nil, e
	}
	firmas := map[string]string{}
	for _, p := range paths {
		h, e := hashArchivo(p)
		if e != nil {
			return nil, e
		}
		firmas[filepath.Base(p)] = h
	}
	return json.Marshal(firmas)
}
func (m motor) estado(parent context.Context) resultado {
	ctx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()
	out, e := m.proceso(ctx, "clamscan", "--database="+m.db, "--version").Output()
	if e != nil {
		return resultado{Version: 2, Estado: "error"}
	}
	r := datosVersion(string(out), time.Now())
	if r.Estado == "vigente" {
		datos, e := m.sello()
		anterior, err := os.ReadFile(filepath.Join(m.db, "centinela.json"))
		if e != nil || err != nil || !bytes.Equal(datos, anterior) {
			r.Estado = "actualizar"
		}
	}
	return r
}

func (m motor) actualizar(parent context.Context) resultado {
	r := resultado{Version: 2, Estado: "falloActualizacion"}
	ctx, cancel := context.WithTimeout(parent, 9*time.Minute)
	defer cancel()
	// El archivo de configuración nunca procede de la extensión ni del sistema.
	conf, e := os.CreateTemp(filepath.Dir(m.db), "freshclam-*.conf")
	if e != nil {
		return r
	}
	defer os.Remove(conf.Name())
	_, e = conf.WriteString(freshConf)
	if conf.Close() != nil || e != nil {
		return r
	}
	for _, n := range append(append([]string{}, archivosDB...), "freshclam") {
		for _, ext := range []string{".cvd", ".cld", ".dat"} {
			fi, err := os.Lstat(filepath.Join(m.db, n+ext))
			if err == nil && !fi.Mode().IsRegular() || err != nil && !os.IsNotExist(err) {
				return r
			}
		}
	}
	// FreshClam comprueba cada base antes de reemplazar la anterior.
	e = m.proceso(ctx, "freshclam", "--config-file="+conf.Name(), "--datadir="+m.db).Run()
	if ctx.Err() != nil {
		r.Estado = "agotado"
		return r
	}
	if e != nil {
		return r
	}
	// Confirmar que el mismo motor del revisor puede cargar las bases y analizar.
	if m.analizar(ctx, []byte("Centinela - control de lectura.")).Estado != "sinCoincidencia" {
		return r
	}
	datos, e := m.sello()
	if e != nil || guardar(filepath.Join(m.db, "centinela.json"), datos, 0600) != nil {
		return r
	}
	return m.estado(parent)
}
func interpretar(exit int, s, stderr string) resultado {
	r := resultado{Estado: "error"}
	if exit == 1 {
		cap := codigo.FindStringSubmatch(s)
		if len(cap) != 2 {
			return r
		}
		firma := cap[1]
		switch {
		case strings.HasPrefix(firma, "Heuristics.Limits.Exceeded"), strings.HasPrefix(firma, "Heuristics.Encrypted"):
			r.Estado = "incompleto"
		case eicar.MatchString(firma):
			r.Estado = "prueba"
		default:
			r.Estado = "detectado"
			r.Firma = firma
		}
		return r
	}
	if exit != 0 || strings.TrimSpace(stderr) != "" || !conocidas.MatchString(s) {
		return r
	}
	lineas := strings.Split(s, "\n")
	for k, esperado := range map[string]string{"stdin:": "stdin: OK", "Scanned files:": "Scanned files: 1", "Infected files:": "Infected files: 0", "Known viruses:": ""} {
		n := 0
		for _, l := range lineas {
			if strings.HasPrefix(l, k) {
				n++
				if esperado != "" && l != esperado {
					return r
				}
			}
		}
		if n != 1 {
			return r
		}
	}
	for _, l := range []string{"FOUND", "ERROR", "WARNING", "Total errors:"} {
		if strings.Contains(s, l) {
			return r
		}
	}
	r.Estado = "sinCoincidencia"
	return r
}
func (m motor) analizar(parent context.Context, contenido []byte) resultado {
	ctx, cancel := context.WithTimeout(parent, 75*time.Second)
	defer cancel()
	fallo := resultado{Estado: "error"}
	tmp, e := os.MkdirTemp(filepath.Dir(m.db), "analisis-")
	if e != nil {
		return fallo
	}
	defer os.RemoveAll(tmp)
	paths, e := m.bases()
	if e != nil {
		return fallo
	}
	opciones := []string{"--tempdir=" + tmp, "--official-db-only=yes", "--alert-encrypted", "--alert-exceeds-max",
		"--max-filesize=64M", "--max-scansize=128M", "--max-files=5000", "--max-recursion=16", "--max-scantime=90000"}
	for _, p := range paths {
		opciones = append(opciones, "--database="+p)
	}
	cmd := m.proceso(ctx, "clamscan", append(opciones, "-")...)
	cmd.Stdin = bytes.NewReader(contenido)
	cmd.Env = append(cmd.Env, "TMPDIR="+tmp)
	var out, errbuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errbuf
	e = cmd.Run()
	if ctx.Err() != nil {
		return resultado{Estado: "agotado"}
	}
	if e != nil && cmd.ProcessState == nil {
		return fallo
	}
	return interpretar(cmd.ProcessState.ExitCode(), out.String(), errbuf.String())
}
func sha(datos []byte) string { sum := sha256.Sum256(datos); return hex.EncodeToString(sum[:]) }
func motorLocal(raiz string) (motor, error) {
	m := motor{filepath.Join(raiz, "motor"), filepath.Join(filepath.Dir(raiz), "firmas")}
	if runtime.GOOS == "linux" && strings.ContainsAny(m.ruta, ":;") {
		return m, fmt.Errorf("ruta de bibliotecas no válida")
	}
	if e := privado(m.db); e != nil {
		return m, e
	}
	return m, nil
}
