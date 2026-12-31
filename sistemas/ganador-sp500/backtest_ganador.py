"""Backtest de «comprar cada enero al ganador del S&P 500 del año anterior» (idea de @gurgavin y @PakBenikasim).

Uso:
    python3 backtest_ganador.py --deslistadas carpeta_csv [--parciales] [--desde 2000]

ganadores.csv trae el top 3 de cada año. Los precios de las que cotizan se bajan de Yahoo; los de las deslistadas
se leen de carpeta_csv/TICKER.csv (date,open,high,low,close,adjusted_close; p. ej. EODHD o un export de AmiBroker/Norgate).
Todo va ajustado por splits y dividendos. Compra en la apertura de la primera sesión del año y vende en la apertura
de la primera del siguiente. Tras un stop, el dinero queda en liquidez (0 %) hasta enero.
"""
import argparse
import json
import os
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd

AQUI = os.path.dirname(os.path.abspath(__file__))
YAHOO = {'JEC': 'J'}  # tickers que han cambiado de nombre
TOL = 1.0001  # evita que el redondeo de Yahoo decida un stop tocado justo (Qualcomm, abril de 2000: -50,0 %)


def yahoo(t, cache):
    fn = os.path.join(cache, urllib.parse.quote(t, safe='') + '.json')
    if not os.path.exists(fn):
        u = (f'https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(YAHOO.get(t, t))}'
             '?period1=915148800&period2=9999999999&interval=1d')
        d = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        open(fn, 'wb').write(d)
    r = json.load(open(fn))['chart']['result'][0]
    q, a = r['indicators']['quote'][0], r['indicators']['adjclose'][0]['adjclose']
    idx = pd.to_datetime(r['timestamp'], unit='s', utc=True).tz_convert('America/New_York').tz_localize(None).normalize()
    return pd.DataFrame({'o': q['open'], 'h': q['high'], 'l': q['low'], 'c': q['close'], 'a': a}, idx, dtype=float)


def precios(t, fuente, carpeta, cache):
    if fuente == 'yahoo':
        d = yahoo(t, cache)
    else:
        d = pd.read_csv(os.path.join(carpeta, t + '.csv'), parse_dates=['date']).set_index('date')
        d.columns = ['o', 'h', 'l', 'c', 'a']
    d = d[~d.index.duplicated(keep='last')].dropna()
    f = d.a / d.c
    return pd.DataFrame({k: d[k] * f for k in 'ohlc'})


def operar(d, y, fijo, movil, modo, coste):
    """Curva diaria de 1 $ invertido el año y. Devuelve (serie, fecha de salida, motivo)."""
    w = d[d.index.year == y]
    sig = d[d.index.year == y + 1]
    v, ent, mx, sale = [], w.o.iloc[0], w.o.iloc[0], None
    o, h, l, c = (w[k].to_numpy() for k in 'ohlc')
    n = len(w)
    for i in range(n):
        if modo == 'intradia':
            nivel = max(ent * (1 - fijo) if fijo else 0, mx * (1 - movil) if movil else 0)
            if nivel and l[i] <= nivel * TOL:
                sale = (i, min(o[i], nivel), 'stop'); break
            mx = max(mx, h[i])
        else:  # señal al cierre, venta en la apertura siguiente
            mx = max(mx, c[i])
            nivel = max(ent * (1 - fijo) if fijo else 0, mx * (1 - movil) if movil else 0)
            if nivel and c[i] <= nivel * TOL and i + 1 < n:
                v.append(c[i]); sale = (i + 1, o[i + 1], 'stop'); break
        v.append(c[i])
    s = pd.Series(index=w.index, dtype=float)
    s.iloc[:len(v)] = v
    if sale:
        s.iloc[sale[0]:] = sale[1]
        fecha, motivo = w.index[sale[0]], 'stop'
    elif len(sig) and w.index[-1] >= pd.Timestamp(y, 12, 20):
        s.iloc[-1] = sig.o.iloc[0]; fecha, motivo = sig.index[0], 'fin de año'
    else:
        fecha, motivo = w.index[-1], 'en curso' if y == 2026 else 'opa'
    s = s / ent * (1 - coste)
    if motivo != 'en curso':
        s.loc[fecha if fecha in s.index else s.index[-1]:] *= 1 - coste
    return s, fecha, motivo


def simular(sel, px, dias, anios, fijo=0, movil=0, modo='cierre', coste=0.0):
    cap, curva, ops = 1.0, [], []
    for y in anios:
        g = sel[sel.anio == y - 1]
        partes = []
        for r in g.itertuples():
            s, f, m = operar(px[r.ticker], y, fijo, movil, modo, coste)
            partes.append(s.reindex(dias[dias.year == y]).ffill())
            ops.append((y, r.ticker, r.empresa, r.rent_pct, round((s.iloc[-1] - 1) * 100, 1), f.date(), m, r.fuente))
        t = pd.concat(partes, axis=1).mean(axis=1) * cap
        curva.append(t); cap = t.iloc[-1]
    return pd.concat(curva), pd.DataFrame(ops, columns='año ticker empresa rent_año_previo_% resultado_% salida motivo fuente'.split())


def metricas(e):
    e = pd.concat([pd.Series([1.0], [e.index[0] - pd.Timedelta(days=1)]), e])
    años = (e.index[-1] - e.index[0]).days / 365.25
    dd = e / e.cummax() - 1
    return dict(final_1000=1000 * e.iloc[-1], cagr=(e.iloc[-1] ** (1 / años) - 1) * 100, dd=dd.min() * 100,
                vol=e.pct_change().std() * 252 ** .5 * 100, ulcer=(dd ** 2).mean() ** .5 * 100)


def seleccion(g, n, parciales):
    g = g if parciales else g[g.parcial == 0]
    return g.sort_values(['anio', 'puesto']).groupby('anio').head(n)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--deslistadas', required=True)
    p.add_argument('--cache', default='/tmp/yahoo_ganador')
    p.add_argument('--parciales', action='store_true', help='cuenta también las que no cotizaban al empezar el año (Sandisk 2025)')
    p.add_argument('--desde', type=int, default=2000)
    p.add_argument('--hasta', type=int, default=2026)
    p.add_argument('--modo', choices=['cierre', 'intradia'], default='cierre')
    p.add_argument('--coste', type=float, default=0.001)
    p.add_argument('--sensibilidad', action='store_true', help='tabla de resultados segun el nivel del stop fijo (1 ganador)')
    p.add_argument('--csv', help='guarda las operaciones de las dos variantes principales')
    a = p.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    g = pd.read_csv(os.path.join(AQUI, 'ganadores.csv'))
    px = {r.ticker: precios(r.ticker, r.fuente, a.deslistadas, a.cache) for r in g.drop_duplicates('ticker').itertuples()}
    sp = yahoo('^SP500TR', a.cache).c.dropna()
    anios = range(a.desde, a.hasta + 1)
    dias = sp.index[(sp.index.year >= a.desde) & (sp.index.year <= a.hasta)]
    base = sp[sp.index < dias[0]].iloc[-1]
    filas = {'S&P 500 con dividendos': metricas(sp[dias] / base)}
    ops = []
    for nombre, n, f, m in [('1 ganador sin stop', 1, 0, 0), ('1 ganador, fijo 35%', 1, .35, 0), ('1 ganador, fijo 25%', 1, .25, 0),
                            ('1 ganador, fijo 25% + movil 45%', 1, .25, .45), ('3 ganadores sin stop', 3, 0, 0),
                            ('3 ganadores, movil 50%', 3, 0, .5)]:
        e, o = simular(seleccion(g, n, a.parciales), px, dias, anios, f, m, a.modo, a.coste)
        filas[nombre] = metricas(e)
        ops.append(o.assign(sistema=nombre))
    print(pd.DataFrame(filas).T.round(1).to_string())
    if a.sensibilidad:
        t = {}
        for f in (.10, .15, .20, .22, .24, .25, .26, .275, .30, .325, .35, .40, .45):
            t[f'{f:.1%}'] = {f'{"fijo+movil 45%" if m else "solo fijo"}, {mo}': metricas(simular(
                seleccion(g, 1, a.parciales), px, dias, anios, f, m, mo, a.coste)[0])['final_1000']
                for m in (.45, 0) for mo in ('cierre', 'intradia')}
        print('\nFinal de 1.000 $ segun el stop fijo\n' + pd.DataFrame(t).T.round(0).astype(int).to_string())
    if a.csv:
        t = pd.concat(ops)
        t[t.sistema.isin(['1 ganador sin stop', '1 ganador, fijo 25% + movil 45%', '3 ganadores, movil 50%'])].to_csv(a.csv, index=False)


if __name__ == '__main__':
    main()
