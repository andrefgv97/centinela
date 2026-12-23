package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// El doble registra las operaciones. Ninguna prueba arranca el motor ni usa red.
type servicioPrueba struct {
	llamadas      string
	situacion     resultado
	dictamen      resultado
	recibido      []byte
	esperarCierre bool
}

func (s *servicioPrueba) estado(context.Context) resultado {
	s.llamadas += "E"
	return s.situacion
}
func (s *servicioPrueba) actualizar(ctx context.Context) resultado {
	s.llamadas += "A"
	if s.esperarCierre {
		<-ctx.Done()
		if ctx.Err() == context.Canceled {
			return resultado{Version: 2, Estado: "cancelado"}
		}
		return resultado{Version: 2, Estado: "agotado"}
	}
	return s.situacion
}
func (s *servicioPrueba) analizar(_ context.Context, b []byte) resultado {
	s.llamadas += "F"
	s.recibido = bytes.Clone(b)
	return s.dictamen
}

// Construir las tramas sin reutilizar enviar permite comprobar el formato de
// Native Messaging de forma independiente, incluso para JSON mal formado.
func tramaPrueba(s string) []byte {
	return append(binary.LittleEndian.AppendUint32(nil, uint32(len(s))), s...)
}

func cabeceraPrueba(tam int, huella string) []byte {
	return tramaPrueba(fmt.Sprintf(`{"version":1,"tam":%d,"huella":%q}`, tam, huella))
}
func bloquePrueba(pos int, datos []byte) []byte {
	return tramaPrueba(fmt.Sprintf(`{"pos":%d,"datos":%q}`, pos, base64.StdEncoding.EncodeToString(datos)))
}

func TestProtocoloArchivo(t *testing.T) {
	for _, n := range []int{1, bloque - 1, bloque, bloque + 1, 2*bloque + 17} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			b := make([]byte, n)
			for i := range b {
				b[i] = byte(i * 37)
			}
			h := fmt.Sprintf("%x", sha256.Sum256(b))
			entrada := bytes.NewBuffer(cabeceraPrueba(n, h))
			var esperada, salida bytes.Buffer
			for pos := 0; pos < n; pos += bloque {
				entrada.Write(bloquePrueba(pos, b[pos:min(n, pos+bloque)]))
				esperada.Write(tramaPrueba(fmt.Sprintf(`{"estado":"listo","pos":%d}`, pos)))
			}
			s := servicioPrueba{situacion: resultado{Estado: "vigente"}, dictamen: resultado{Estado: "detectado", Firma: "Prueba.Local"}}
			r := atender(t.Context(), entrada, &salida, &s, false)
			if r != (resultado{Estado: "detectado", Firma: "Prueba.Local", Huella: h}) || s.llamadas != "EF" ||
				!bytes.Equal(s.recibido, b) || entrada.Len() != 0 {
				t.Fatalf("dictamen %+v, secuencia %q, bytes recibidos %d", r, s.llamadas, len(s.recibido))
			}
			if !bytes.Equal(salida.Bytes(), esperada.Bytes()) {
				t.Fatalf("acuses %q, esperados %q", salida.String(), esperada.String())
			}
		})
	}
}

func TestProtocoloCabecera(t *testing.T) {
	h := strings.Repeat("a", 64)
	casos := map[string][]byte{
		"sin cabecera":          nil,
		"prefijo parcial":       {2, 0},
		"longitud cero":         tramaPrueba(""),
		"longitud excesiva":     binary.LittleEndian.AppendUint32(nil, ^uint32(0)),
		"cabecera larga":        tramaPrueba(`{"version":2,"accion":"estado"}` + strings.Repeat(" ", 512)),
		"lectura incompleta":    tramaPrueba("abc")[:6],
		"json incompleto":       tramaPrueba(`{"version":2`),
		"valor escalar":         tramaPrueba("1"),
		"otra version":          tramaPrueba(`{"version":3,"accion":"estado"}`),
		"operacion con archivo": tramaPrueba(`{"version":1,"accion":"actualizar","tam":1,"huella":"` + h + `"}`),
		"destino externo":       tramaPrueba(`{"version":2,"accion":"actualizar","url":"otro"}`),
		"duplicado":             tramaPrueba(`{"version":2,"accion":"estado","accion":"actualizar"}`),
		"mayuscula":             tramaPrueba(`{"version":2,"Accion":"estado"}`),
		"anidado":               tramaPrueba(`{"version":2,"accion":["estado"]}`),
		"nulo":                  tramaPrueba(`{"version":2,"accion":"actualizar","huella":null}`),
		"dos objetos":           tramaPrueba(`{"version":2,"accion":"estado"}{}`),
		"campo de bloque":       tramaPrueba(`{"version":2,"accion":"estado","pos":0}`),
		"sin tam":               tramaPrueba(`{"version":1,"huella":"` + h + `"}`),
		"sin huella":            tramaPrueba(`{"version":1,"tam":3}`),
		"cero":                  cabeceraPrueba(0, h),
		"negativo":              cabeceraPrueba(-1, h),
		"mas de 64 MiB":         cabeceraPrueba(maxBytes+1, h),
		"sha incompleto":        cabeceraPrueba(1, h[:63]),
		"sha fuera de rango":    cabeceraPrueba(1, strings.Repeat("z", 64)),
	}
	for nombre, entrada := range casos {
		t.Run(nombre, func(t *testing.T) {
			var salida bytes.Buffer
			var s servicioPrueba
			r := atender(t.Context(), bytes.NewReader(entrada), &salida, &s, false)
			if r.Estado != "error" || s.llamadas != "" || salida.Len() != 0 {
				t.Fatalf("dictamen %+v, operaciones %q, salida %q", r, s.llamadas, salida.String())
			}
		})
	}
}

func TestProtocoloBloquesInvalidos(t *testing.T) {
	h := fmt.Sprintf("%x", sha256.Sum256([]byte("a")))
	casos := []struct {
		nombre   string
		tam      int
		datos    []byte
		esperado string
	}{
		{"sin bloque", 1, nil, "error"},
		{"truncado", 1, bloquePrueba(0, []byte("a"))[:8], "error"},
		{"posicion", 1, bloquePrueba(1, []byte("a")), "error"},
		{"sin posicion", 1, tramaPrueba(`{"datos":"YQ=="}`), "error"},
		{"base64", 1, tramaPrueba(`{"pos":0,"datos":"??=="}`), "error"},
		{"bits sobrantes", 1, tramaPrueba(`{"pos":0,"datos":"YR=="}`), "error"},
		{"campo extra", 1, tramaPrueba(`{"pos":0,"datos":"YQ==","tam":1}`), "error"},
		{"bloque largo", 1, bloquePrueba(0, []byte("aa")), "error"},
		{"parte incompleta", 2, bloquePrueba(0, []byte("a")), "error"},
		{"bloque repetido", bloque + 1, append(bloquePrueba(0, make([]byte, bloque)), bloquePrueba(0, []byte("a"))...), "error"},
		{"trama excesiva", 1, binary.LittleEndian.AppendUint32(nil, 4*bloque/3+257), "error"},
		{"otro contenido", 1, bloquePrueba(0, []byte("b")), "cambio"},
	}
	for _, c := range casos {
		t.Run(c.nombre, func(t *testing.T) {
			s := servicioPrueba{situacion: resultado{Estado: "vigente"}}
			entrada := bytes.NewReader(append(cabeceraPrueba(c.tam, h), c.datos...))
			r := atender(t.Context(), entrada, io.Discard, &s, false)
			if r != (resultado{Estado: c.esperado}) || s.llamadas != "E" {
				t.Fatalf("dictamen %+v, operaciones %q", r, s.llamadas)
			}
		})
	}
}

func TestProtocoloDisponibilidad(t *testing.T) {
	for _, c := range []struct {
		estado             string
		ocupado            bool
		esperado, llamadas string
	}{
		{"vigente", true, "error", ""},
		{"ausente", false, "actualizar", "E"},
		{"actualizar", false, "actualizar", "E"},
		{"error", false, "error", "E"},
		{"desconocido", false, "error", "E"},
	} {
		t.Run(c.estado, func(t *testing.T) {
			// El límite exacto se acepta, pero sin base vigente ni siquiera se pide el primer bloque.
			entrada := bytes.NewReader(cabeceraPrueba(maxBytes, strings.Repeat("0", 64)))
			var salida bytes.Buffer
			s := servicioPrueba{situacion: resultado{Estado: c.estado}}
			r := atender(t.Context(), entrada, &salida, &s, c.ocupado)
			if r != (resultado{Estado: c.esperado}) || s.llamadas != c.llamadas || salida.Len() != 0 {
				t.Fatalf("dictamen %+v, operaciones %q", r, s.llamadas)
			}
		})
	}
}

func TestProtocoloGestion(t *testing.T) {
	vigente := resultado{Version: 2, Estado: "vigente", Motor: motorVersion, Firmas: 28219, Fecha: 1797912000}
	ocupado := resultado{Version: 2, Estado: "ocupado"}
	fallo := resultado{Version: 2, Estado: "error"}
	for _, c := range []struct {
		solicitud string
		ocupado   bool
		llamadas  string
		espera    resultado
	}{
		{`{"version":2,"accion":"estado"}`, false, "E", vigente},
		{`{"version":2,"accion":"actualizar"}`, false, "A", vigente},
		{`{"version":2,"accion":"estado"}`, true, "", ocupado},
		{`{"version":2,"accion":"actualizar"}`, true, "", ocupado},
		{`{"version":2,"accion":"otra"}`, false, "", fallo},
		{`{"version":2}`, false, "", fallo},
		{`{"version":2,"accion":"actualizar","tam":0}`, false, "", fallo},
		{`{"version":2,"accion":"estado","huella":""}`, false, "", fallo},
	} {
		var salida bytes.Buffer
		s := servicioPrueba{situacion: vigente}
		r := atender(t.Context(), bytes.NewReader(tramaPrueba(c.solicitud)), &salida, &s, c.ocupado)
		if r != c.espera || s.llamadas != c.llamadas || salida.Len() != 0 {
			t.Errorf("%s, ocupado=%t: %+v, llamadas %q", c.solicitud, c.ocupado, r, s.llamadas)
		}
	}
}

func TestProtocoloDesconexion(t *testing.T) {
	lectura, escritura, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer lectura.Close()
	if _, err = escritura.Write(tramaPrueba(`{"version":2,"accion":"actualizar"}`)); err != nil {
		t.Fatal(err)
	}
	escritura.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	s := servicioPrueba{esperarCierre: true}
	r := atender(ctx, lectura, io.Discard, &s, false)
	if r.Estado != "cancelado" || s.llamadas != "A" {
		t.Fatalf("cierre del navegador: %+v", r)
	}
}

func TestInterpretarClamScan(t *testing.T) {
	ok := "stdin: OK\nKnown viruses: 3628217\nScanned files: 1\nInfected files: 0\n"
	for _, c := range []struct {
		exit                      int
		out, err, esperado, firma string
	}{
		{0, ok, "", "sinCoincidencia", ""},
		{2, ok, "", "error", ""},
		{0, ok, "salida parcial", "error", ""},
		{0, strings.Replace(ok, "3628217", "0", 1), "", "error", ""},
		{0, strings.Replace(ok, "files: 1", "files: 0", 1), "", "error", ""},
		{0, strings.Replace(ok, "files: 0", "files: 1", 1), "", "error", ""},
		{0, ok + "WARNING: aviso", "", "error", ""},
		{0, ok + "Total errors: 1", "", "error", ""},
		{1, ok, "", "error", ""},
		{1, "stdin: Eicar-Test-Signature FOUND\n", "", "prueba", ""},
		{1, "stdin: Win.Test.EICAR.UNOFFICIAL FOUND", "", "prueba", ""},
		{1, "stdin: Heuristics.Limits.Exceeded.MaxFileSize FOUND", "", "incompleto", ""},
		{1, "stdin: Heuristics.Encrypted.Zip FOUND", "", "incompleto", ""},
		{1, "stdin: Firma.Ejemplo-42 FOUND", "", "detectado", "Firma.Ejemplo-42"},
		{1, "stdin: <texto> FOUND", "", "error", ""},
	} {
		r := interpretar(c.exit, c.out, c.err)
		if r.Estado != c.esperado || r.Firma != c.firma {
			t.Errorf("salida %d, %q, stderr %q: %+v", c.exit, c.out, c.err, r)
		}
	}
}

func TestInterpretarRechazaResumenContradictorio(t *testing.T) {
	lineas := []string{"stdin: OK", "Known viruses: 3628217", "Scanned files: 1", "Infected files: 0"}
	contrarias := []string{"stdin: no se leyó", "Known viruses: 0", "Scanned files: 0", "Infected files: 1"}
	for i, original := range lineas {
		for _, extra := range []string{original, contrarias[i]} {
			for _, par := range []string{original + "\n" + extra, extra + "\n" + original} {
				resumen := strings.Replace(strings.Join(lineas, "\n"), original, par, 1)
				if r := interpretar(0, resumen, ""); r.Estado != "error" {
					t.Errorf("resumen duplicado o contradictorio aceptado %q: %+v", resumen, r)
				}
				if extra == original {
					break
				} // El orden no cambia dos líneas idénticas.
			}
		}
	}
}

func TestDatosVersion(t *testing.T) {
	ahora := time.Date(2026, 12, 8, 14, 5, 0, 0, time.UTC)
	v := "ClamAV " + motorVersion
	for _, c := range []struct {
		dif    time.Duration
		estado string
	}{
		{0, "vigente"}, {-7 * 24 * time.Hour, "vigente"}, {time.Hour, "vigente"},
		{-7*24*time.Hour - time.Second, "actualizar"}, {time.Hour + time.Second, "actualizar"},
	} {
		fecha := ahora.Add(c.dif)
		r := datosVersion(v+"/28219/"+fecha.Format(time.ANSIC)+"\n", ahora)
		if r != (resultado{Version: 2, Estado: c.estado, Motor: motorVersion, Firmas: 28219, Fecha: fecha.Unix()}) {
			t.Errorf("%v: %+v", c.dif, r)
		}
	}
	if r := datosVersion(v+"\n", ahora); r.Estado != "ausente" || r.Motor != motorVersion {
		t.Errorf("sin daily: %+v", r)
	}
	for _, s := range []string{"", "ClamAV 0.0.0", v + "/2", v + "/0/" + ahora.Format(time.ANSIC), v + "/x/" + ahora.Format(time.ANSIC), v + "/1/fecha"} {
		if r := datosVersion(s, ahora); r.Estado != "error" {
			t.Errorf("versión inválida %q: %+v", s, r)
		}
	}
}

func TestBasesYSello(t *testing.T) {
	m := motor{db: t.TempDir()}
	escribir := func(nombre string, tam int) {
		t.Helper()
		if e := os.WriteFile(filepath.Join(m.db, nombre), make([]byte, tam), 0600); e != nil {
			t.Fatal(e)
		}
	}
	escribir("daily.cld", 512)
	escribir("main.cvd", 512)
	if _, err := m.bases(); err == nil {
		t.Fatal("base incompleta aceptada")
	}
	escribir("bytecode.cvd", 511)
	if _, err := m.bases(); err == nil {
		t.Fatal("archivo truncado aceptado")
	}
	escribir("bytecode.cvd", 512)
	escribir("otra.hsb", 512)
	bases, err := m.bases()
	if err != nil || len(bases) != 3 {
		t.Fatalf("bases %q, error %v", bases, err)
	}
	// Las exclusiones de daily se aplican antes de cargar el resto.
	for i, nombre := range []string{"daily.cld", "main.cvd", "bytecode.cvd"} {
		if bases[i] != filepath.Join(m.db, nombre) {
			t.Fatalf("orden de bases incorrecto %q", bases)
		}
	}
	sello, err := m.sello()
	if err != nil {
		t.Fatal(err)
	}
	var lista map[string]string
	if json.Unmarshal(sello, &lista) != nil || len(lista) != 3 {
		t.Fatalf("sello: %s", sello)
	}
	for _, nombre := range []string{"daily.cld", "main.cvd", "bytecode.cvd"} {
		if lista[nombre] != fmt.Sprintf("%x", sha256.Sum256(make([]byte, 512))) {
			t.Errorf("sello incorrecto para %s", nombre)
		}
	}
	escribir("daily.cld", 513)
	otro, err := m.sello()
	if err != nil || bytes.Equal(sello, otro) {
		t.Fatal("no cambió el sello al cambiar daily")
	}
	escribir("daily.cvd", 512)
	if _, err := m.bases(); err == nil {
		t.Fatal("conflicto entre daily.cld y daily.cvd aceptado")
	}
	if err := os.Remove(filepath.Join(m.db, "daily.cvd")); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(m.db, "main.cvd")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("otra.hsb", filepath.Join(m.db, "main.cvd")); err != nil {
		t.Fatal(err)
	}
	if _, err := m.bases(); err == nil {
		t.Fatal("enlace simbólico aceptado")
	}
}

func TestProtocoloSalidaCerrada(t *testing.T) {
	// Si el navegador deja de leer, no debe solicitarse ni procesarse el archivo.
	lectura, escritura := io.Pipe()
	lectura.Close()
	defer escritura.Close()
	s := servicioPrueba{situacion: resultado{Estado: "vigente"}}
	h := fmt.Sprintf("%x", sha256.Sum256([]byte("a")))
	datos := bloquePrueba(0, []byte("a"))
	entrada := bytes.NewReader(append(cabeceraPrueba(1, h), datos...))
	r := atender(t.Context(), entrada, escritura, &s, false)
	if r.Estado != "error" || s.llamadas != "E" || entrada.Len() != len(datos) {
		t.Fatalf("dictamen %+v, operaciones %q, bytes pendientes %d", r, s.llamadas, entrada.Len())
	}
}

func TestProtocoloPropagaFalloDeActualizacion(t *testing.T) {
	fallo := resultado{Version: 2, Estado: "falloActualizacion"}
	s := servicioPrueba{situacion: fallo}
	entrada := bytes.NewReader(tramaPrueba(`{"version":2,"accion":"actualizar"}`))
	r := atender(t.Context(), entrada, io.Discard, &s, false)
	if r != fallo || s.llamadas != "A" {
		t.Fatalf("dictamen %+v, operaciones %q", r, s.llamadas)
	}
}
