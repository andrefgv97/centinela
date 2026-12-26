package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// Un paquete de mentira con la forma del de verdad: el motor son dos guiones
// que solo dicen su versión. Nada de esto usa red ni toca la cuenta del usuario.
func paquetePrueba(t *testing.T) (conf, src, ejecutable string) {
	t.Helper()
	if runtime.GOOS != "linux" {
		t.Skip("el paquete de mentira imita al de Linux")
	}
	raiz := t.TempDir()
	conf, src = filepath.Join(raiz, "Perfil con espacios"), filepath.Join(raiz, "recursos")
	guion := "#!/bin/sh\necho 'ClamAV " + motorVersion + "'\n"
	archivos := map[string]string{
		"extension/manifest.json": `{"version":"` + version + `"}`,
		"motor/bin/clamscan":      guion, "motor/bin/freshclam": guion,
		"motor/lib/uno": "1", "motor/lib/dos": "2", "motor/lib/tres": "3",
	}
	inv := map[string]string{}
	for n, texto := range archivos {
		p := filepath.Join(src, n)
		if e := os.MkdirAll(filepath.Dir(p), 0700); e != nil {
			t.Fatal(e)
		}
		if e := os.WriteFile(p, []byte(texto), 0700); e != nil {
			t.Fatal(e)
		}
		inv[n] = sha([]byte(texto))
	}
	b, _ := json.Marshal(inv)
	if e := os.WriteFile(filepath.Join(src, "contenido.json"), b, 0600); e != nil {
		t.Fatal(e)
	}
	antes := paqueteSHA
	paqueteSHA = sha(b)
	t.Cleanup(func() { paqueteSHA = antes })
	ejecutable = filepath.Join(raiz, "Iniciar Centinela")
	if e := os.WriteFile(ejecutable, []byte("conector"), 0700); e != nil {
		t.Fatal(e)
	}
	return conf, src, ejecutable
}

func escribirRegistro(t *testing.T, conf, app string, b []byte) string {
	t.Helper()
	reg, e := registroDir(conf, app)
	if e == nil {
		e = os.MkdirAll(filepath.Dir(reg), 0700)
	}
	if e == nil {
		e = os.WriteFile(reg, b, 0600)
	}
	if e != nil {
		t.Fatal(e)
	}
	return reg
}

func leer(t *testing.T, p string) string {
	t.Helper()
	b, e := os.ReadFile(p)
	if e != nil {
		t.Fatal(e)
	}
	return string(b)
}

func TestInstalarSobreVersionAnterior(t *testing.T) {
	conf, src, exe := paquetePrueba(t)
	base := filepath.Join(conf, "Centinela", "Integrado")
	// Así quedó la 1.5.0 en este equipo: su carpeta, sus firmas y dos navegadores.
	vieja := filepath.Join(base, "1.5.0", "centinela")
	firma := filepath.Join(base, "firmas", "daily.cld")
	for _, p := range []string{vieja, firma} {
		if e := os.MkdirAll(filepath.Dir(p), 0700); e != nil {
			t.Fatal(e)
		}
		if e := os.WriteFile(p, []byte("de antes"), 0700); e != nil {
			t.Fatal(e)
		}
	}
	chrome := escribirRegistro(t, conf, "chrome", registroDe(base, "1.5.0"))
	brave := escribirRegistro(t, conf, "brave", registroDe(base, "1.5.0"))

	ext, e := instalar(conf, "chrome", src, exe, false)
	if e != nil {
		t.Fatalf("no se pudo pasar de la 1.5.0 a la %s: %v", version, e)
	}
	if ext != filepath.Join(base, version, "extension") || leer(t, filepath.Join(ext, "manifest.json")) == "" {
		t.Fatalf("carpeta de la extensión %q", ext)
	}
	if leer(t, chrome) != string(registroDe(base, version)) {
		t.Fatalf("Chrome sigue en la versión anterior: %s", leer(t, chrome))
	}
	if leer(t, brave) != string(registroDe(base, "1.5.0")) {
		t.Fatal("se cambió un navegador que no se había elegido")
	}
	if leer(t, vieja) != "de antes" || leer(t, firma) != "de antes" {
		t.Fatal("se perdió algo de la instalación anterior")
	}
	// Repetir no cambia nada y deja limpia la carpeta.
	if _, e = instalar(conf, "chrome", src, exe, false); e != nil {
		t.Fatal(e)
	}
	for _, dir := range []string{base, filepath.Dir(chrome)} {
		lista, _ := os.ReadDir(dir)
		for _, x := range lista {
			if strings.HasPrefix(x.Name(), ".") {
				t.Fatalf("quedaron restos en %s: %s", dir, x.Name())
			}
		}
	}
	// Desvincular también sirve para un navegador que se quedó en la anterior.
	if _, e = instalar(conf, "brave", src, exe, true); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Lstat(brave); !os.IsNotExist(e) {
		t.Fatal("Brave sigue vinculado")
	}
	if _, e = os.Lstat(chrome); e != nil {
		t.Fatal("se desvinculó también Chrome")
	}
}

func TestInstalarRespetaRegistrosAjenos(t *testing.T) {
	conf, src, exe := paquetePrueba(t)
	base := filepath.Join(conf, "Centinela", "Integrado")
	propio := string(registroDe(base, "1.5.0"))
	for caso, texto := range map[string]string{
		"vacío":              "",
		"otro objeto":        "{}",
		"no es JSON":         "hola",
		"otra carpeta":       string(registroDe(filepath.Join(conf, "Otra"), "1.5.0")),
		"carpeta disfrazada": strings.Replace(propio, "1.5.0", "../../1.5.0", 1),
		"sin número":         string(registroDe(base, "nueva")),
		"otra extensión":     strings.Replace(propio, "liegbccf", "aaaaaaaa", 1),
		"otro permiso más":   strings.Replace(propio, `"`+origen+`"`, `"`+origen+`","chrome-extension://aaaaaaaa/"`, 1),
		"otro programa":      strings.Replace(propio, "/centinela\"", "/otro\"", 1),
		"campo añadido":      strings.Replace(propio, "{", `{"extra":1,`, 1),
		"cambiado a mano":    propio + "\n",
	} {
		t.Run(caso, func(t *testing.T) {
			if texto == propio {
				t.Fatal("el caso no cambia nada")
			}
			reg := escribirRegistro(t, conf, "chrome", []byte(texto))
			for _, quitar := range []bool{false, true} {
				if _, e := instalar(conf, "chrome", src, exe, quitar); e == nil {
					t.Fatalf("aceptado con quitar=%t", quitar)
				}
				if leer(t, reg) != texto {
					t.Fatalf("se tocó el registro con quitar=%t", quitar)
				}
			}
			if _, e := os.Lstat(filepath.Join(base, version)); !os.IsNotExist(e) {
				t.Fatal("se instaló algo antes de mirar el registro")
			}
		})
	}
}

func TestRegistroSinCambiosDeFormato(t *testing.T) {
	// Byte a byte lo que escribía la 1.5.0. Si cambia, no se la reconocería.
	esperado := `{
  "name": "com.centinela.integrado",
  "description": "Centinela · ClamAV",
  "type": "stdio",
  "path": "/casa/Centinela/Integrado/1.5.0/centinela",
  "allowed_origins": [
    "chrome-extension://liegbccfgbhiclklfndndbjhjpdokamo/"
  ]
}`
	if b := registroDe("/casa/Centinela/Integrado", "1.5.0"); !bytes.Equal(b, []byte(esperado)) {
		t.Fatalf("%s", b)
	}
	if !registroPropio([]byte(esperado), "/casa/Centinela/Integrado") || registroPropio([]byte(esperado), "/otra") {
		t.Fatal("no se reconoce el registro propio")
	}
}
