package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"syscall"
	"time"
)

const bloque = 192 << 10
const origen = "chrome-extension://liegbccfgbhiclklfndndbjhjpdokamo/"
const nombre = "com.centinela.integrado"

var hexSHA = regexp.MustCompile(`^[a-f0-9]{64}$`)

type solicitud struct {
	Version int     `json:"version"`
	Accion  *string `json:"accion"`
	Tam     *int    `json:"tam"`
	Huella  *string `json:"huella"`
}
type parte struct {
	Pos   *int   `json:"pos"`
	Datos string `json:"datos"`
}

// Delimitación de Native Messaging. Se rechazan claves ambiguas, repetidas,
// anidadas o sobrantes. Chrome envía posiciones y tamaños enteros.
func recibir(r io.Reader, v any, lim int) error {
	var n uint32
	if binary.Read(r, binary.LittleEndian, &n) != nil || n == 0 || int(n) > lim {
		return io.ErrUnexpectedEOF
	}
	b := make([]byte, n)
	if _, e := io.ReadFull(r, b); e != nil {
		return e
	}
	bad := errors.New("trama incorrecta")
	d := json.NewDecoder(bytes.NewReader(b))
	if t, e := d.Token(); e != nil || t != json.Delim('{') {
		return bad
	}
	keys := map[string]bool{}
	for d.More() {
		k, e := d.Token()
		s, ok := k.(string)
		if !ok || e != nil || keys[s] {
			return bad
		}
		keys[s] = true
		switch s {
		case "version", "accion", "tam", "huella", "pos", "datos":
		default:
			return bad
		}
		value, e := d.Token()
		if e != nil || value == nil {
			return bad
		}
		if _, nested := value.(json.Delim); nested {
			return bad
		}
	}
	d = json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if e := d.Decode(v); e != nil {
		return e
	}
	if d.Decode(new(any)) != io.EOF {
		return bad
	}
	return nil
}
func enviar(w io.Writer, v any) error {
	b, e := json.Marshal(v)
	if e != nil {
		return e
	}
	if e = binary.Write(w, binary.LittleEndian, uint32(len(b))); e != nil {
		return e
	}
	_, e = w.Write(b)
	return e
}

type servicio interface {
	estado(context.Context) resultado
	actualizar(context.Context) resultado
	analizar(context.Context, []byte) resultado
}

// Un puerto por operación. Cuando el navegador cierra la tubería, se
// cancela la espera y también el proceso de análisis o actualización.
func vigilar(parent context.Context, r io.Reader) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithCancel(parent)
	if f, ok := r.(*os.File); ok {
		go func() { var b [1]byte; _, _ = f.Read(b[:]); cancel() }()
	}
	return ctx, cancel
}
func atender(ctx context.Context, r io.Reader, w io.Writer, m servicio, ocupado bool) resultado {
	fallo := resultado{Estado: "error"}
	var q solicitud
	if recibir(r, &q, 512) != nil {
		return fallo
	}
	if q.Version == 2 {
		fallo.Version = 2
		if q.Tam != nil || q.Huella != nil || q.Accion == nil {
			return fallo
		}
		if ocupado {
			return resultado{Version: 2, Estado: "ocupado"}
		}
		op, cancel := vigilar(ctx, r)
		defer cancel()
		switch *q.Accion {
		case "estado":
			return m.estado(op)
		case "actualizar":
			return m.actualizar(op)
		default:
			return fallo
		}
	}
	if ocupado || q.Version != 1 || q.Accion != nil || q.Tam == nil || *q.Tam <= 0 || *q.Tam > maxBytes || q.Huella == nil || !hexSHA.MatchString(*q.Huella) {
		return fallo
	}
	switch m.estado(ctx).Estado {
	case "vigente":
	case "ausente", "actualizar":
		return resultado{Estado: "actualizar"}
	default:
		return fallo
	}
	contenido := make([]byte, 0, *q.Tam)
	for len(contenido) < *q.Tam {
		if enviar(w, map[string]any{"estado": "listo", "pos": len(contenido)}) != nil {
			return fallo
		}
		var p parte
		if recibir(r, &p, 4*bloque/3+256) != nil || p.Pos == nil || *p.Pos != len(contenido) {
			return fallo
		}
		datos, e := base64.StdEncoding.Strict().DecodeString(p.Datos)
		if e != nil || len(datos) != min(bloque, *q.Tam-len(contenido)) {
			return fallo
		}
		contenido = append(contenido, datos...)
	}
	h := sha(contenido)
	if h != *q.Huella {
		return resultado{Estado: "cambio"}
	}
	op, cancel := vigilar(ctx, r)
	defer cancel()
	out := m.analizar(op, contenido)
	out.Huella = h
	return out
}
func puerto(raiz string) int {
	ctx, fin := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer fin()
	// Evitar que una trama incompleta retenga el bloqueo indefinidamente.
	reloj := time.AfterFunc(110*time.Second, func() { fin(); _ = os.Stdin.Close() })
	defer reloj.Stop()
	m, e := motorLocal(raiz)
	if e != nil || verificarMotor(raiz) != nil {
		_ = enviar(os.Stdout, resultado{Version: 2, Estado: "error"})
		return 1
	}
	f, e := os.OpenFile(filepath.Join(filepath.Dir(m.db), ".motor.lock"), os.O_CREATE|os.O_RDWR|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0600)
	if e != nil {
		return 1
	}
	defer f.Close()
	if fi, err := f.Stat(); err != nil || !fi.Mode().IsRegular() || fi.Mode().Perm()&0077 != 0 {
		return 1
	}
	err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
	if err != nil && !errors.Is(err, syscall.EWOULDBLOCK) {
		return 1
	}
	resp := atender(ctx, os.Stdin, os.Stdout, conPlazo{m, reloj}, err != nil)
	if enviar(os.Stdout, resp) != nil {
		return 1
	}
	return 0
}

type conPlazo struct {
	motor
	reloj *time.Timer
}

func (m conPlazo) actualizar(ctx context.Context) resultado {
	m.reloj.Reset(570 * time.Second)
	return m.motor.actualizar(ctx)
}
