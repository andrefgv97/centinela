package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

func dialogo(t string) {
	if runtime.GOOS != "darwin" {
		fmt.Println(t)
		return
	}
	_ = exec.Command("/usr/bin/osascript", "-e", `on run argv
 display dialog (item 1 of argv) with title "Centinela · ClamAV" buttons {"Aceptar"} default button "Aceptar"
 end run`, t).Run()
}
func escoger() (string, bool) {
	script := `set respuesta to choose from list {"Google Chrome", "Microsoft Edge", "Brave", "Chromium"} with title "Centinela ` + version + `" with prompt "Elige el navegador para Centinela y su antivirus local. La instalación se guarda en tu cuenta. Podrás descargar las firmas desde el revisor." OK button name "Continuar" cancel button name "Cancelar"
 if respuesta is false then return ""
 set accion to button returned of (display dialog ("Centinela · " & (item 1 of respuesta) & return & return & "Activar prepara la extensión con ClamAV incluido y conecta solo este navegador. Desvincular retira únicamente la conexión.") with title "Centinela" buttons {"Cancelar", "Desvincular", "Activar"} default button "Activar" cancel button "Cancelar")
 return accion & "|" & (item 1 of respuesta)`
	b, e := exec.Command("/usr/bin/osascript", "-e", script).Output()
	if e != nil {
		return "", false
	}
	cmd, app, _ := strings.Cut(strings.TrimSpace(string(b)), "|")
	return map[string]string{"Google Chrome": "chrome", "Microsoft Edge": "edge", "Brave": "brave", "Chromium": "chromium"}[app], cmd == "Desvincular"
}
func ejecutar() int {
	syscall.Umask(0077)
	if os.Geteuid() == 0 {
		return 1
	}
	exe, e := os.Executable()
	if e != nil {
		return 1
	}
	exe, e = filepath.EvalSymlinks(exe)
	if e != nil {
		return 1
	}
	dir := filepath.Dir(exe)
	if filepath.Base(exe) == "centinela" {
		if len(os.Args) < 2 || os.Args[1] != origen || filepath.Base(dir) != version {
			return 1
		}
		return puerto(dir)
	}
	conf, e := os.UserConfigDir()
	if e != nil {
		return 1
	}
	mac := runtime.GOOS == "darwin"
	src := filepath.Join(dir, "recursos")
	if mac {
		src = filepath.Join(filepath.Dir(dir), "Resources", "paquete")
	}
	var app string
	var quitar bool
	if mac && (len(os.Args) == 1 || strings.HasPrefix(os.Args[1], "-psn_")) {
		app, quitar = escoger()
		if app == "" {
			return 0
		}
	} else if len(os.Args) == 2 || len(os.Args) == 3 && os.Args[2] == "--quitar" {
		app = os.Args[1]
		quitar = len(os.Args) == 3
	} else if len(os.Args) == 1 {
		fmt.Println("Centinela · Antivirus integrado\nElige tu navegador escribiendo chrome, edge, brave o chromium.")
		if _, e = fmt.Scanln(&app); e != nil {
			return 1
		}
	} else {
		return 1
	}
	if _, ok := navegadores[app]; !ok {
		return 1
	}
	ruta, e := instalar(conf, app, src, exe, quitar)
	if e != nil {
		dialogo("No se pudo completar la operación. " + e.Error())
		return 1
	}
	if quitar {
		dialogo("Navegador desvinculado. La extensión y las firmas permanecen en tu cuenta. Consulta la guía para retirarlas.")
		return 0
	}
	url := map[string]string{"chrome": "chrome", "edge": "edge", "brave": "brave", "chromium": "chrome", "chrome-for-testing": "chrome"}[app] + "://extensions"
	dialogo("Centinela y ClamAV están listos.\n\n1. Abre " + url + " y activa el modo de desarrollador.\n2. Pulsa Cargar descomprimida y elige la carpeta extension.\n\n" + ruta + "\n\n3. En Centinela, abre Correo seguro → Revisar un archivo → Actualizar firmas. Se necesita Internet para las firmas.\n\nSi ya tenías la 1.5.0, esta ocupa su sitio y conserva tus ajustes. Las anteriores quítalas de la lista, para no tener dos.")
	if mac {
		_ = exec.Command("/usr/bin/open", "-R", ruta).Run()
	}
	return 0
}
func main() { os.Exit(ejecutar()) }
