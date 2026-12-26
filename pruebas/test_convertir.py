"""Pruebas del conversor de listas (herramientas/convertir.py) y de quien las
trae (herramientas/listas.py). No hacen falta ni navegador ni red.

Ejecutar: python3 -m unittest discover -s pruebas -p 'test_*.py'
"""
import importlib.util
import json
import re
import tempfile
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def cargar(nombre):
    ruta = RAIZ / "herramientas" / f"{nombre}.py"
    spec = importlib.util.spec_from_file_location("centinela_" + nombre, ruta)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


C, L = cargar("convertir"), cargar("listas")


def red(linea):
    """Las reglas de Chrome que salen de una línea: [(¿página?, acción, condición)]."""
    r = C.leer_regla(linea)
    return [(pagina, d["action"]["type"], d["condition"]) for pagina, d in C.a_dnr(r)] if r else None


def oculta(linea):
    return C.leer_ocultacion(linea)


class ReglasDeRed(unittest.TestCase):
    def test_lo_corriente(self):
        self.assertEqual(red("||anuncios.com^"), [(None, "block", {"requestDomains": ["anuncios.com"]})])
        self.assertEqual(red("/banner/*$image,script,third-party"),
                         [(None, "block", {"urlFilter": "/banner/*", "isUrlFilterCaseSensitive": False, "resourceTypes": ["image", "script"], "domainType": "thirdParty"})])
        self.assertEqual(red("@@||cdn.com/visor.js$domain=a.com|~b.a.com"),
                         [(None, "allow", {"urlFilter": "||cdn.com/visor.js", "isUrlFilterCaseSensitive": False, "initiatorDomains": ["a.com"], "excludedInitiatorDomains": ["b.a.com"]})])
        # «todo menos imágenes» no puede alcanzar a la página entera.
        self.assertEqual(red("||x.com^$~image")[0][2]["excludedResourceTypes"], ["image", "main_frame"])
        self.assertEqual(red("*$script,denyallow=cdn.com,domain=a.com")[0][2],
                         {"resourceTypes": ["script"], "initiatorDomains": ["a.com"], "excludedRequestDomains": ["cdn.com"]})
        self.assertEqual(red("||x.com^$to=a.x.com")[0][2]["requestDomains"], ["a.x.com"])
        self.assertEqual(red("||x.com^$xhr,method=post")[0][2]["requestMethods"], ["post"])

    def test_prioridades(self):
        prioridad = lambda linea: C.a_dnr(C.leer_regla(linea))[0][1]["priority"]
        self.assertLess(prioridad("||x.com^"), prioridad("@@||x.com^$domain=a.com"))
        self.assertLess(prioridad("@@||x.com^$domain=a.com"), prioridad("||x.com^$important"))
        self.assertLess(prioridad("||x.com^$important"), prioridad("@@||x.com^$important,domain=a.com"))

    def test_ventanas_emergentes_y_paginas_enteras(self):
        [(pagina, accion, c)] = red("||emergente.com^$popup")
        self.assertEqual((pagina, accion, c["resourceTypes"]), ("emergente", "block", ["main_frame"]))
        # Solo si la abre otra web: ni lo que escribes ni lo que sale de un buscador.
        self.assertIn("com", c["initiatorDomains"])
        self.assertIn("duckduckgo.com", c["excludedInitiatorDomains"])
        [(pagina, _, c)] = red("||trampa.com^$document")
        self.assertEqual((pagina, c), ("pagina", {"requestDomains": ["trampa.com"], "resourceTypes": ["main_frame"]}))
        [(pagina, _, c)] = red("||mala.com^$all")
        self.assertEqual((pagina, "main_frame" in c["resourceTypes"], "script" in c["resourceTypes"]), ("pagina", True, True))
        # Una excepción de página deja abrirla; no apaga el bloqueo dentro de ella.
        self.assertEqual(red("@@||buena.com^$document"), [("pagina", "allow", {"requestDomains": ["buena.com"], "resourceTypes": ["main_frame"]})])

    def test_lo_que_se_descarta_entero(self):
        for linea in ("||x.com/a.js$redirect=noopjs", "||x.com/a.js$rewrite=abp-resource:blank-js", "||x.com^$csp=script-src 'none'",
                      "||x.com^$removeparam=utm", "||x.com^$replace=/a/b/", "||x.com^$permissions=geolocation=()", "||x.com^$urltransform=/a/b/",
                      "||x.com^$cookie=id", "||x.com^$header=server:x", "@@||x.com^$genericblock", "||x.com^$opcion-inventada",
                      "||x.com^$domain=~no vale", "||x.com^$method=trace", "/a(?!b)/", "||ñandú.com/a^", "*", "|blob:https://$script",
                      "||x.com^$script,~script"):
            with self.subTest(linea):
                self.assertFalse(red(linea))

    def test_un_no_ilegible_descarta_y_un_si_ilegible_se_salta(self):
        self.assertIsNone(red("||x.com^$domain=a.com|~???"))
        self.assertEqual(red("||x.com^$domain=a.com|???")[0][2]["initiatorDomains"], ["a.com"])
        # Un número IPv6 nunca es la web que tienes delante.
        self.assertEqual(red("||x.com^$domain=~[::1]|a.com")[0][2]["initiatorDomains"], ["a.com"])

    def test_dominio_con_cualquier_terminacion(self):
        de = red("||x.com^$domain=tienda.*")[0][2]["initiatorDomains"]
        self.assertTrue({"tienda.com", "tienda.com.mx", "tienda.es"} <= set(de))

    def test_expresiones_regulares(self):
        self.assertEqual(red(r"/^https?:\/\/x\.com\/[a-z]{4}\.js/$script")[0][2],
                         {"regexFilter": r"^https?:\/\/x\.com\/[a-z]{4}\.js", "isUrlFilterCaseSensitive": False, "resourceTypes": ["script"]})
        self.assertEqual(red("/publicidad/")[0][2]["urlFilter"], "publicidad")

    def test_se_funden_y_se_numeran(self):
        crudas = [d for linea in ("||a.com^", "||b.com^", "||sub.a.com^", "||c.com^$script", "@@||d.com^$domain=e.com") for _, d in C.a_dnr(C.leer_regla(linea))]
        final = C.fundir(crudas)
        self.assertEqual([d["condition"].get("requestDomains") for d in final], [["a.com", "b.com"], ["c.com"], ["d.com"]])
        self.assertEqual([d["id"] for d in final], [1, 2, C.ID_PERMITIR + 1])


class ReglasDeAspecto(unittest.TestCase):
    def test_lo_corriente(self):
        self.assertEqual(oculta("##.anuncio"), ([], [], "ocultar", ".anuncio"))
        self.assertEqual(oculta("a.com,~b.a.com##.x > div"), (["a.com"], ["b.a.com"], "ocultar", ".x > div"))
        self.assertEqual(oculta("a.com#@#.x"), (["a.com"], [], "excepcion", ".x"))
        self.assertEqual(oculta("a.*##.x"), (["a.*"], [], "ocultar", ".x"))
        self.assertEqual(oculta("a.com#?#.x:-abp-has(> b)"), (["a.com"], [], "ocultar", ".x:has(> b)"))
        self.assertEqual(oculta("ñandú.com##.x")[0], ["xn--and-6ma2c.com"])
        self.assertEqual(oculta("a.com##.ñ")[3], ".\\f1 ")
        self.assertIsNone(oculta("||x.com/a##b"))

    def test_lo_que_se_busca_por_texto(self):
        self.assertEqual(oculta("a.com##.x:has-text(Publicidad)")[2:], ("texto", [".x", ["t", "Publicidad"]]))
        self.assertEqual(oculta("a.com##.x:has-text(/^ad$/i):upward(2)")[3], [".x", ["t", "/^ad$/i"], ["u", 2]])
        self.assertEqual(oculta("a.com##.x:has(> b:has-text(Ad))")[3], [".x", ["h", ["> b", ["t", "Ad"]]]])
        self.assertEqual(oculta("a.com##.x:not(:has-text(b)) > i")[3], [".x", ["n", ["", ["t", "b"]]], ["q", "> i"]])
        self.assertEqual(oculta("a.com##.x:has-text(it's)")[3], [".x", ["t", "it's"]])
        # En todas las webs a la vez, no: sería lento y difícil de revisar.
        self.assertEqual(oculta("##.x:has-text(Ad)")[0], "fuera")

    def test_estilos_solo_inofensivos(self):
        self.assertEqual(oculta("a.com##.x:style(padding-top: 0 !important; height: auto)")[2:], ("estilo", ".x{padding-top:0!important;height:auto!important}"))
        self.assertEqual(oculta("a.com##body { overflow: auto !important; }")[3], "body{overflow:auto!important}")
        self.assertEqual(oculta("a.com##.x:style(display: none)")[2], "ocultar")
        self.assertEqual(oculta("a.com##.x {remove: true;}")[2:], ("ocultar", ".x"))
        for malo in ("background: url(http://x.com/a.png)", "background-image: image-set('a' 1x)", "content: 'x'", "width: calc(1px)", "behavior: none",
                     "color: red} body{display:none", "--x: 1", "width: expression(1)"):
            with self.subTest(malo):
                self.assertEqual(oculta(f"a.com##.x:style({malo})")[0], "fuera")
        self.assertEqual(oculta("##body:style(overflow: auto)")[0], "fuera", "un cambio de estilo en todas las webs no se admite")

    def test_nada_que_se_ejecute(self):
        for linea in ("a.com##+js(set, x, 1)", "a.com#%#//scriptlet('x')", "a.com#%#window.x = 1", "a.com#@%#window.x = 1", "a.com##^script:has-text(x)",
                      "a.com##script:inject(x.js)", "a.com#$#abort-on-property-read x", "a.com##.x:xpath(//a)", "a.com##.x:matches-css(a: b)", "a.com##.x:watch-attr(a)"):
            with self.subTest(linea):
                self.assertEqual((oculta(linea) or ("fuera",))[0], "fuera")

    def test_un_selector_a_medias_no_se_come_los_demas(self):
        for s in (".x{", ".x}", ".x[a", ".x:not(.y", ".x)", '.x[a="b]', ".x/*", "<b", ".x >", "> .x", ".x\\", ".x\n.y"):
            with self.subTest(s):
                self.assertFalse(C.css_sano(s))
        for s in (".x", 'a[href^="x)"]', "div:not(.a, .b) + p", ".a\\:b"):
            with self.subTest(s):
                self.assertTrue(C.css_sano(s))


class LoQueSale(unittest.TestCase):
    """De las listas inventadas de pruebas/listas y de las de verdad."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.ficticias, cls.reales = Path(cls.tmp.name) / "a", Path(cls.tmp.name) / "b"
        cls.informe, _ = C.construir(cls.ficticias, RAIZ / "pruebas" / "listas")
        cls.informe_real, _ = C.construir(cls.reales, RAIZ / "listas")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def reglas(self, conjunto):
        return json.loads((self.ficticias / "reglas" / f"{conjunto}.json").read_text(encoding="utf-8"))

    def test_excepciones_globales_a_lo_bloqueado(self):
        permitido = json.dumps([d for d in self.reglas("anuncios") if d["action"]["type"] == "allow"])
        self.assertIn("libre.test/visor.js", permitido)
        self.assertIn("anuncios.test/permitido.js", permitido)   # solo en una web
        self.assertNotIn("anuncios.test/abierto.js", permitido)
        self.assertEqual(self.informe["excepciones_globales_descartadas"], ["[anuncios] @@||anuncios.test/abierto.js"])

    def test_una_lista_anula_lo_de_otra(self):
        todo = "".join((self.ficticias / "reglas" / f"{c}.json").read_text(encoding="utf-8") for c in C.CONJUNTOS)
        self.assertNotIn("anulada.test", todo)

    def test_cada_cosa_en_su_conjunto(self):
        self.assertIn("emergente.test", json.dumps(self.reglas("emergentes")))
        self.assertIn("trampa.test", json.dumps(self.reglas("emergentes")))
        self.assertIn("peligrosa.test", json.dumps(self.reglas("peligrosos")))
        self.assertNotIn("emergente.test", json.dumps(self.reglas("anuncios")))

    def test_lo_que_hay_en_extension_sale_de_las_listas(self):
        """Lo que se publica es, byte a byte, lo que da el conversor con ./listas."""
        generados = [p.relative_to(self.reales) for p in self.reales.rglob("*") if p.is_file()]
        self.assertGreater(len(generados), 12)
        distintos = [str(p) for p in generados if (self.reales / p).read_bytes() != (RAIZ / "extension" / p).read_bytes()]
        self.assertEqual(distintos, [], "hay que ejecutar ./construir.sh")
        guardado = json.loads((RAIZ / "informe-conversion.json").read_text(encoding="utf-8"))
        self.assertEqual(self.informe_real, guardado, "hay que ejecutar ./construir.sh")

    def test_ninguna_direccion_en_el_codigo_generado(self):
        for p in (self.reales / "ocultar").glob("*.js"):
            self.assertNotIn("://", p.read_text(encoding="utf-8").replace("*://", ""), p.name)


class TraerLasListas(unittest.TestCase):
    def test_huellas(self):
        L.comprobar()
        fuentes = json.loads((RAIZ / "listas" / "FUENTES.json").read_text(encoding="utf-8"))
        self.assertRegex(fuentes["fecha"], r"^\d{4}-\d\d-\d\d$")
        self.assertEqual(set(fuentes["listas"]), set(L.FUENTES))
        self.assertEqual({n for n, *_ in C.LISTAS}, set(L.FUENTES))
        for nombre, d in fuentes["listas"].items():
            self.assertRegex(d["revision"], r"^[0-9a-f]{40}$", nombre)

    def test_no_guarda_cosas_raras(self):
        for datos in (b"||a.com^\x00", b"||a.com^\x1b[2J", b"<!DOCTYPE html><p>404", b"  <html>"):
            with self.subTest(datos), self.assertRaises(L.Rechazada):
                L.texto_seguro(datos, "x")
        with self.assertRaises(UnicodeDecodeError):
            L.texto_seguro(b"\xff\xfe", "x")
        self.assertEqual(L.texto_seguro("ñ\r\n".encode(), "x"), "ñ\n")
        with self.assertRaises(L.Rechazada):
            list(L.incluidos("%include easylist:../../secreto%"))
        self.assertEqual(list(L.incluidos("! hola\n%include easylist:easylist/a.txt%")), [("texto", "! hola"), ("trozo", "easylist/a.txt")])


if __name__ == "__main__":
    unittest.main()
