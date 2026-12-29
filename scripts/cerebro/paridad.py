#!/usr/bin/env python3
"""Casos de paridad entre el juez de Python (juez.py, el original) y src/worker/lib/juez.ts.

    python3 scripts/cerebro/paridad.py      escribe test/fixtures/juez-paridad.json

Genera series con números inventados (siempre las mismas: semilla fija), corre el juez original y guarda
entradas y salidas. test/juez.test.ts corre el de TypeScript con las mismas entradas y exige lo mismo.
"""
import json, random, sys
from datetime import date, timedelta
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import juez  # noqa: E402

azar = random.Random(29)


def poisson(lam):
    L, k, p = 2.718281828459045 ** -lam, 0, 1.0
    while True:
        p *= azar.random()
        if p <= L:
            return k
        k += 1


def serie(dias, base, desde, efecto=0.0, ini_efecto=None, largo=14, huecos=()):
    s = {}
    for i in range(dias):
        d = desde + timedelta(days=i)
        lam = base * (1.2 if i % 7 in (0, 1) else 1.0)
        if ini_efecto and ini_efecto <= d < ini_efecto + timedelta(days=largo):
            lam *= 1 + efecto
        s[d] = poisson(lam) + (0.5 if base > 50 and i % 11 == 0 else 0)
    for h in huecos:
        s.pop(h, None)
    return s


casos = []
d0 = date(2026, 1, 1)
for n in range(40):
    base = azar.choice([0.3, 1, 3, 6, 10, 25, 80])
    largo = azar.choice([7, 14, 28])
    efecto = azar.choice([-0.6, -0.3, 0, 0, 0.3, 0.6, 1.5])
    inicio = d0 + timedelta(days=azar.choice([20, 200, 380, 395]))
    huecos = [inicio + timedelta(days=2)] if n % 9 == 4 else []
    if n % 13 == 6:
        huecos += [d0 + timedelta(days=100 + i) for i in range(40)]
    s = serie(410, base, d0, efecto, inicio, largo, huecos)
    hoy = inicio + timedelta(days=azar.choice([largo + 1, largo + 5, 3]))
    espera = "sube" if n % 4 else "baja"
    pruebas = [{"id": str(n), "fecha": str(inicio), "que": f"prueba {n}", "numero": "x", "espera": espera, "dias": str(largo)}]
    if n % 5 == 2:
        pruebas.append({"id": f"{n}b", "fecha": str(inicio + timedelta(days=3)), "que": "otra", "numero": "x", "espera": "sube", "dias": "7"})
    metas = [
        {"meta": "Meta suma", "numero": "x", "cuenta": "28", "inicio": "3", "objetivo": str(base * 40), "fecha": str(hoy + timedelta(days=20))},
        {"meta": "Meta último", "numero": "x", "cuenta": "", "inicio": "", "objetivo": "5", "fecha": str(hoy - timedelta(days=2))},
        {"meta": "Sin números", "numero": "y", "cuenta": "7", "inicio": "", "objetivo": "9", "fecha": str(hoy)},
    ]
    numeros = {"x": s}
    nombres = {p["numero"] for p in pruebas} | {"x", "y"}
    pr = [juez.leer_pruebas.__wrapped__(p) if hasattr(juez.leer_pruebas, "__wrapped__") else p for p in pruebas]
    renglones = juez.revisar_pruebas(numeros, pr, hoy)
    casos.append({
        "hoy": str(hoy),
        "serie": {str(d): v for d, v in sorted(s.items())},
        "pruebas": pruebas,
        "metas": metas,
        "esperado": {
            "pruebas": [[p["id"], r, det] for p, r, det in renglones],
            "metas": juez.revisar_metas(numeros, metas, hoy),
            "cortadas": juez.cortadas(numeros, nombres, hoy),
            "picos": juez.picos(numeros, hoy),
        },
    })

salida = AQUI.parent.parent / "test" / "fixtures" / "juez-paridad.json"
salida.parent.mkdir(exist_ok=True)
salida.write_text(json.dumps({"version": juez.VERSION, "casos": casos}, ensure_ascii=False, indent=0), encoding="utf-8")
cuenta = {}
for c in casos:
    for _, r, _ in c["esperado"]["pruebas"]:
        cuenta[r] = cuenta.get(r, 0) + 1
print(f"{len(casos)} casos en {salida}: {cuenta}")
