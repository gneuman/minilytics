#!/usr/bin/env python3
# Copia del juez de la carpeta gratis (gnb-website/kits/cerebro-de-marketing/juez/juez.py). Si cambia allá, se copia aquí y se corre paridad.py; aquí no se edita.
"""El juez del cerebro de marketing. Es código, no IA: ningún agente lo edita ni discute lo que dice.

    python3 juez/juez.py                    revisa cada prueba de pruebas.csv y cada meta de metas.csv, al día de hoy
    python3 juez/juez.py --hoy 2027-02-01   lo mismo, como si fuera otro día
    python3 juez/juez.py --picos            los días que se salieron de lo normal (para preguntar qué pasó)
    python3 juez/juez.py --prueba           se prueba a sí mismo con números inventados

Hace una sola pregunta por prueba: de todos los periodos normales del mismo largo que hubo antes,
¿cuántos llegaron a lo que dio la prueba? Si casi ninguno, se ve real. Si muchos, todavía no se sabe.
Lee numeros/diario.csv, pruebas.csv y metas.csv. Escribe juez/veredictos.md.
Un día que falta es un día que no se sabe: nunca se vuelve cero.
Solo necesita Python 3.
"""
import csv, random, statistics, sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

VERSION = "1.0"
RAIZ = Path(__file__).resolve().parent.parent
HISTORIA = 365      # días hacia atrás que cuentan como "lo normal"
MINIMO = 60         # periodos normales completos que hacen falta para opinar
RARO = 0.05         # la prueba tiene que superar a 95 de cada 100 periodos normales
CAMBIO = 0.15       # y moverse al menos 15% contra la mediana, para que valga la pena
POCOS = 20          # menos de esto entre la prueba y lo normal: mide algo que pase más seguido
CORTE = 3           # días sin número para decir que una fuente se cortó


class Error(Exception):
    """Un archivo trae algo mal. No se revisa nada hasta corregirlo."""


def fecha(s):
    return date.fromisoformat((s or "").strip())


def leer_csv(ruta):
    if not ruta.exists():
        return []
    with open(ruta, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def leer_numeros(ruta):
    """{numero: {dia: valor}}. Un valor vacío o un día sin renglón no se sabe."""
    datos, malos = defaultdict(dict), []
    for n, r in enumerate(leer_csv(ruta), 2):
        crudo, num = (r.get("valor") or "").strip(), (r.get("numero") or "").strip()
        if not crudo:
            continue
        try:
            d, v = fecha(r.get("fecha")), float(crudo.replace(",", ""))
        except ValueError:
            malos.append(f"numeros/diario.csv renglón {n}: no se lee la fecha o el valor ({r.get('fecha')}, {crudo}).")
            continue
        if not num:
            malos.append(f"numeros/diario.csv renglón {n}: no dice qué número es.")
            continue
        if d in datos[num] and datos[num][d] != v:
            malos.append(f"numeros/diario.csv renglón {n}: {num} del {d} dice {v:g} aquí y {datos[num][d]:g} antes. Deja solo el correcto.")
        datos[num].setdefault(d, v)
    if malos:
        raise Error("\n".join(malos))
    return datos


def leer_pruebas(ruta):
    filas = [r for r in leer_csv(ruta) if (r.get("id") or "").strip()]
    malos, vistos = [], set()
    for r in filas:
        nom = f"pruebas.csv, prueba {r['id'].strip()}"
        if r["id"].strip() in vistos:
            malos.append(f"{nom}: ese id se repite.")
        vistos.add(r["id"].strip())
        try:
            fecha(r.get("fecha"))
        except ValueError:
            malos.append(f"{nom}: no se lee la fecha ({r.get('fecha')}). Escríbela así: 2027-01-15.")
        dias = (r.get("dias") or "").strip()
        if not dias.isdigit() or int(dias) < 1:
            malos.append(f"{nom}: los días a vigilar tienen que ser 1 o más, no «{dias}».")
        if (r.get("espera") or "").strip().lower() not in ("sube", "baja"):
            malos.append(f"{nom}: «espera» tiene que ser sube o baja, no «{r.get('espera')}».")
        if not (r.get("numero") or "").strip():
            malos.append(f"{nom}: no dice qué número debe mover.")
    if malos:
        raise Error("\n".join(malos))
    return filas


def suma(serie, inicio, dias):
    """Suma de un periodo, o None si le falta algún día."""
    total = 0.0
    for i in range(dias):
        v = serie.get(inicio + timedelta(days=i))
        if v is None:
            return None
        total += v
    return total


def faltantes(serie, inicio, dias):
    return [inicio + timedelta(days=i) for i in range(dias) if (inicio + timedelta(days=i)) not in serie]


def juzgar(serie, inicio, dias, espera, hoy):
    """Devuelve (respuesta, detalle). Las respuestas son siempre las mismas palabras."""
    fin = inicio + timedelta(days=dias - 1)
    if hoy <= fin:
        return "TODAVÍA NO", f"faltan {(fin - hoy).days + 1} días; se revisa el {fin + timedelta(days=1)}"
    huecos = faltantes(serie, inicio, dias)
    if huecos:
        lista = ", ".join(str(d) for d in huecos[:5]) + (" y más" if len(huecos) > 5 else "")
        return "FALTAN DÍAS", f"no hay número de {lista}. Consíguelos; nunca los pongas en cero"
    dio = suma(serie, inicio, dias)
    normales = []
    for atras in range(dias, HISTORIA + 1):
        s = suma(serie, inicio - timedelta(days=atras), dias)
        if s is not None:
            normales.append(s)
    if len(normales) < MINIMO:
        return "SIN HISTORIA", f"hay {len(normales)} periodos normales completos y hacen falta {MINIMO} (unos {MINIMO + 2 * dias} días antes de la prueba)"
    mediana = statistics.median(normales)
    if dio + mediana < POCOS:
        return "MUY POCOS", f"dio {dio:g} y lo normal es {mediana:g}: con tan poco no se distingue la suerte. Mide algo que pase más seguido"
    arriba = sum(1 for s in normales if s >= dio)
    abajo = sum(1 for s in normales if s <= dio)
    cambio = (dio - mediana) / mediana if mediana else float("inf")
    cuenta = f"dio {dio:g}; lo normal en {dias} días es {mediana:g} ({cambio:+.0%}); {arriba} de {len(normales)} periodos normales llegaron hasta ahí"
    if arriba / len(normales) <= RARO and cambio >= CAMBIO:
        r = "DIO MÁS DE LO NORMAL"
    elif abajo / len(normales) <= RARO and cambio <= -CAMBIO:
        r = "DIO MENOS DE LO NORMAL"
        cuenta = f"dio {dio:g}; lo normal en {dias} días es {mediana:g} ({cambio:+.0%}); {abajo} de {len(normales)} periodos normales bajaron hasta ahí"
    else:
        return "TODAVÍA NO SE SABE", cuenta + ". Puede ser suerte"
    esperado = (r == "DIO MÁS DE LO NORMAL") == (espera == "sube")
    return r, cuenta + (". Se movió hacia donde se esperaba" if esperado else ". Se movió al revés de lo que se esperaba")


def revisar_pruebas(numeros, pruebas, hoy):
    renglones = []
    for p in pruebas:
        num, inicio, dias = p["numero"].strip(), fecha(p["fecha"]), int(p["dias"])
        serie = numeros.get(num, {})
        if not serie:
            renglones.append((p, "SIN DATOS", f"no hay ningún número «{num}» en numeros/diario.csv"))
            continue
        r, detalle = juzgar(serie, inicio, dias, p["espera"].strip().lower(), hoy)
        fin = inicio + timedelta(days=dias - 1)
        cruces = [o["id"].strip() for o in pruebas if o is not p and o["numero"].strip() == num
                  and fecha(o["fecha"]) <= fin and fecha(o["fecha"]) + timedelta(days=int(o["dias"]) - 1) >= inicio]
        if cruces and r in ("DIO MÁS DE LO NORMAL", "DIO MENOS DE LO NORMAL"):
            detalle += f". Causa dudosa: corrió los mismos días que la prueba {', '.join(cruces)}; ninguna se vuelve regla"
        renglones.append((p, r, detalle))
    return renglones


def revisar_metas(numeros, metas, hoy):
    renglones = []
    for m in metas:
        nombre, num = (m.get("meta") or "").strip(), (m.get("numero") or "").strip()
        if not nombre:
            continue
        serie = {d: v for d, v in numeros.get(num, {}).items() if d <= hoy}
        try:
            objetivo, limite = float(m.get("objetivo") or ""), fecha(m.get("fecha"))
        except ValueError:
            renglones.append(f"- **{nombre}**: le falta el objetivo o la fecha en metas.csv.")
            continue
        if not serie:
            renglones.append(f"- **{nombre}**: todavía no hay números de «{num}».")
            continue
        ultimo = max(serie)
        cuenta = (m.get("cuenta") or "ultimo").strip().lower()
        if cuenta.isdigit():
            n = int(cuenta)
            inicio = ultimo - timedelta(days=n - 1)
            primero = min(serie)
            como = f"en los {n} días al {ultimo}"
            if primero > inicio:
                # Los números empiezan después: se suma lo que hay y se dice, nunca se rellena.
                n, inicio = (ultimo - primero).days + 1, primero
                como = f"en los {n} días que hay números (desde el {primero}), al {ultimo}"
            actual = suma(serie, inicio, n)
            if actual is None:
                renglones.append(f"- **{nombre}**: faltan días entre {inicio} y {ultimo}; no se suma con huecos.")
                continue
        else:
            actual, como = serie[ultimo], f"al {ultimo}"
        falta = objetivo - actual
        quedan = (limite - hoy).days
        partida = (m.get("inicio") or "").strip()
        avance = ""
        if partida:
            try:
                p0 = float(partida)
                if objetivo != p0:
                    avance = f" ({(actual - p0) / (objetivo - p0):.0%} del camino desde {p0:g})"
            except ValueError:
                pass
        renglones.append(f"- **{nombre}**: {actual:g} {como}; la meta es {objetivo:g} para el {limite}{avance}. "
                         + (f"Faltan {falta:g} y quedan {quedan} días." if falta > 0 else "Ya se llegó."))
    return renglones


def cortadas(numeros, nombres, hoy):
    avisos = []
    for num in sorted(nombres):
        serie = numeros.get(num)
        if serie:
            ultimo = max(d for d in serie if d <= hoy) if any(d <= hoy for d in serie) else None
            if ultimo and (hoy - ultimo).days > CORTE:
                avisos.append(f"- «{num}» no trae números desde el {ultimo}. Revisa la conexión antes de creerle a cualquier respuesta.")
    return avisos


def picos(numeros, hoy, cuantos=3):
    """Los días sueltos que se dispararon y la mejor semana del año, para preguntarle al dueño qué pasó."""
    salida = []
    for num, serie in sorted(numeros.items()):
        dias = sorted(d for d in serie if d <= hoy and (hoy - d).days <= HISTORIA)
        hallados = []
        for d in dias:
            antes = [serie[d - timedelta(days=i)] for i in range(1, 29) if (d - timedelta(days=i)) in serie]
            if len(antes) < 20:
                continue
            med = statistics.median(antes)
            mad = max(statistics.median(abs(x - med) for x in antes), 1.0)
            if serie[d] > med + 4 * mad and serie[d] >= 2 * max(med, 1):
                hallados.append(((serie[d] - med) / mad, d, serie[d], med))
        hallados.sort(reverse=True)
        for _, d, v, med in hallados[:cuantos]:
            salida.append(f"- {num}, el {d}: {v:g} contra {med:g} de un día normal. ¿Qué hiciste ese día o el anterior?")
        semanas = [(suma(serie, d, 7), d) for d in dias]
        semanas = [(s, d) for s, d in semanas if s is not None]
        if len(semanas) >= 60:
            mediana = statistics.median(s for s, _ in semanas)
            mejor, desde = max(semanas)
            if mejor > 0 and mejor >= 1.5 * mediana:
                salida.append(f"- {num}, la mejor semana arrancó el {desde}: {mejor:g} contra {mediana:g} de una semana normal. ¿Qué cambió ese día?")
    return salida


def autoprueba(veces=400):
    """Números inventados. Sin efecto, el juez debe decir 'dio más' muy pocas veces; con efecto, casi siempre."""
    azar = random.Random(7)

    def poisson(lam):
        L, k, p = 2.718281828459045 ** -lam, 0, 1.0
        while True:
            p *= azar.random()
            if p <= L:
                return k
            k += 1

    def corrida(efecto):
        hoy0 = date(2027, 1, 1)
        base = azar.uniform(4, 12)
        serie = {hoy0 + timedelta(days=i): poisson(base * (1.2 if (i % 7) in (0, 1) else 1.0)) for i in range(400)}
        inicio = hoy0 + timedelta(days=380)
        for i in range(14):
            d = inicio + timedelta(days=i)
            if d in serie:
                serie[d] = poisson(base * (1 + efecto))
        r, _ = juzgar(serie, inicio, 14, "sube", hoy0 + timedelta(days=400))
        return r == "DIO MÁS DE LO NORMAL"

    sin = sum(corrida(0.0) for _ in range(veces)) / veces
    con = sum(corrida(0.6) for _ in range(veces)) / veces
    con30 = sum(corrida(0.3) for _ in range(veces)) / veces
    print(f"Juez {VERSION}, {veces} corridas con números inventados (14 días, 4 a 12 por día):")
    print(f"- Sin ningún efecto dijo «dio más» {sin:.1%} de las veces (debe quedar en 5% o menos).")
    print(f"- Con 60% más, lo vio {con:.0%} de las veces.")
    print(f"- Con 30% más, lo vio {con30:.0%} de las veces. Lo chico se le escapa: por eso «todavía no se sabe» no es un fracaso.")
    return sin <= RARO


def main(args):
    hoy = date.today()
    if "--hoy" in args:
        hoy = fecha(args[args.index("--hoy") + 1])
    if "--prueba" in args:
        return 0 if autoprueba() else 1
    try:
        numeros = leer_numeros(RAIZ / "numeros" / "diario.csv")
        if "--picos" in args:
            lista = picos(numeros, hoy)
            print("\n".join(lista) if lista else "Ningún día se salió de lo normal (o hay menos de 28 días de números).")
            return 0
        pruebas = leer_pruebas(RAIZ / "pruebas.csv")
        metas = leer_csv(RAIZ / "metas.csv")
    except Error as e:
        texto = f"# Veredictos\n\nNO SE REVISÓ. Corrige esto y vuelve a correr el juez:\n\n{e}\n"
        (RAIZ / "juez" / "veredictos.md").write_text(texto, encoding="utf-8")
        print(texto)
        return 1
    nombres = {p["numero"].strip() for p in pruebas} | {(m.get("numero") or "").strip() for m in metas if (m.get("numero") or "").strip()}
    partes = [f"# Veredictos al {hoy}", "", f"Juez {VERSION}. Lo escribe el código; no se edita a mano.", ""]
    avisos = cortadas(numeros, nombres, hoy)
    if avisos:
        partes += ["## Se cortó una fuente", "", *avisos, ""]
    partes += ["## Metas", "", *(revisar_metas(numeros, metas, hoy) or ["- No hay metas en metas.csv. Pide una al dueño: un número y una fecha."]), ""]
    partes += ["## Pruebas", ""]
    renglones = revisar_pruebas(numeros, pruebas, hoy)
    if not renglones:
        partes.append("- No hay pruebas en pruebas.csv todavía.")
    for p, r, detalle in renglones:
        partes.append(f"- **Prueba {p['id'].strip()}** ({(p.get('que') or '').strip()}): **{r}**. {detalle[:1].upper() + detalle[1:]}.")
    texto = "\n".join(partes) + "\n"
    (RAIZ / "juez" / "veredictos.md").write_text(texto, encoding="utf-8")
    print(texto)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
