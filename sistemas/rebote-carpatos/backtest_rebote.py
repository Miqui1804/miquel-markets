"""Backtest del sistema de rebote de Carpatos, con la misma logica barra a barra que rebote_carpatos.afl.

Uso:
    python3 backtest_rebote.py --yahoo ^GSPC            # descarga el historico diario de Yahoo
    python3 backtest_rebote.py --csv spx.csv           # CSV con Date,Open,High,Low,Close (p. ej. export de AmiBroker)
    python3 backtest_rebote.py --yahoo ^NDX --k 2.5 --desde 2000-01-01
"""
import argparse
import json
import urllib.request

import numpy as np
import pandas as pd


def descargar_yahoo(simbolo):
    url = (f'https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(simbolo)}'
           '?period1=0&period2=9999999999&interval=1d')
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    r = json.load(urllib.request.urlopen(req, timeout=60))['chart']['result'][0]
    q = r['indicators']['quote'][0]
    df = pd.DataFrame({'Open': q['open'], 'High': q['high'], 'Low': q['low'], 'Close': q['close']},
                      index=pd.to_datetime(r['timestamp'], unit='s').normalize()).dropna()
    return df[~df.index.duplicated(keep='last')]


def leer_csv(ruta):
    df = pd.read_csv(ruta, index_col=0, parse_dates=True)
    df.columns = [c.strip().capitalize() for c in df.columns]
    return df[['Open', 'High', 'Low', 'Close']].sort_index()


def simular(df, P=20, K=2.0, N=3, modo='acumulados', ventana=20, caducidad=40, consumir=False,
            salida='dias', stop_formacion=False, dias=20, coste=0.0005, con_setup=True):
    """salida: 'media' (cierre bajo la media), 'banda' (objetivo en la banda superior + cierre bajo la media)
    o 'dias' (cierre tras `dias` sesiones, por defecto). stop_formacion: stop en el minimo de las dos velas."""
    O, H, L, C = (df[c].to_numpy() for c in ('Open', 'High', 'Low', 'Close'))
    ma = df['Close'].rolling(P).mean().to_numpy()
    sd = df['Close'].rolling(P).std(ddof=0).to_numpy()  # StDev de AmiBroker: poblacional
    inf, sup = ma - K * sd, ma + K * sd
    bajo = C < inf
    suma_bajo = pd.Series(bajo.astype(int)).rolling(ventana).sum().to_numpy()

    armado, ultimo_armado, seguidos = False, -10**9, 0
    en_pos, precio_e, stop, barra_e = False, 0.0, 0.0, -1
    trades = []
    for i in range(max(P, ventana) + 2, len(C)):
        # 1) salidas, desde la barra siguiente a la entrada
        if en_pos and i > barra_e:
            px, motivo = None, ''
            if stop_formacion and L[i] <= stop:
                px, motivo = min(O[i], stop), 'stop'
            elif salida == 'banda' and H[i] >= sup[i - 1]:
                px, motivo = max(O[i], sup[i - 1]), 'objetivo'
            elif salida in ('media', 'banda') and C[i] < ma[i]:
                px, motivo = C[i], 'bajo media'
            elif salida == 'dias' and i - barra_e >= dias:
                px, motivo = C[i], 'tiempo'
            if px is not None:
                trades.append(dict(entrada=df.index[barra_e], precio_e=precio_e, salida=df.index[i],
                                   precio_s=px, motivo=motivo, barras=i - barra_e))
                en_pos = False
        # 2) entrada: setup armado + dos velas previas totalmente fuera de la media + rotura de su maximo
        elif not en_pos:
            dos_fuera = L[i - 1] > ma[i - 1] and L[i - 2] > ma[i - 2]
            nivel = max(H[i - 1], H[i - 2])
            if (armado or not con_setup) and dos_fuera and H[i] > nivel:
                en_pos, barra_e = True, i
                precio_e = max(O[i], nivel)
                stop = min(L[i - 1], L[i - 2])
                if consumir:
                    armado = False
        # 3) el setup se arma (o se renueva) con el cierre bajo la banda que completa N cierres
        seguidos = seguidos + 1 if bajo[i] else 0
        evento = seguidos >= N if modo == 'seguidos' else (bajo[i] and suma_bajo[i] >= N)
        if evento:
            armado, ultimo_armado = True, i
        if armado and caducidad > 0 and i - ultimo_armado > caducidad:
            armado = False

    t = pd.DataFrame(trades, columns=['entrada', 'precio_e', 'salida', 'precio_s', 'motivo', 'barras'])
    t['ret'] = (t.precio_s * (1 - coste)) / (t.precio_e * (1 + coste)) - 1
    estado = dict(armado=armado, en_posicion=en_pos, media=ma[-1], banda_inf=inf[-1],
                  ultimo_cierre_bajo_banda=df.index[ultimo_armado] if ultimo_armado >= 0 else None,
                  dos_velas_fuera=bool(L[-1] > ma[-1] and L[-2] > ma[-2]), nivel_rotura=max(H[-1], H[-2]))
    return t, estado


def curva(df, t, coste=0.0005):
    """Capital diario con el 100 % invertido en cada operacion (liquidez sin remunerar)."""
    r = pd.Series(0.0, index=df.index)
    for x in t.itertuples():
        a, b = df.index.get_indexer([x.entrada, x.salida])
        precios = np.r_[x.precio_e * (1 + coste), df['Close'].iloc[a:b].to_numpy(), x.precio_s * (1 - coste)]
        r.iloc[a:b + 1] += precios[1:] / precios[:-1] - 1
    return (1 + r).cumprod()


def metricas(df, t, desde):
    t = t[t.entrada >= desde]
    d = df[df.index >= desde]
    if not len(t):
        return dict(ops=0)
    eq = curva(d, t)
    anos = (eq.index[-1] - eq.index[0]).days / 365.25
    g, p = t.ret[t.ret > 0].sum(), -t.ret[t.ret <= 0].sum()
    bh = d['Close'] / d['Close'].iloc[0]
    return dict(ops=len(t), aciertos=(t.ret > 0).mean(), media_op=t.ret.mean(), pf=g / p if p else np.inf,
                cagr=eq.iloc[-1] ** (1 / anos) - 1, max_dd=(eq / eq.cummax() - 1).min(),
                exposicion=t.barras.sum() / len(d),
                cagr_bh=bh.iloc[-1] ** (1 / anos) - 1, max_dd_bh=(bh / bh.cummax() - 1).min())


def adelante(df, t, desde, horizontes=(5, 10, 20, 60, 120)):
    """Rentabilidad media a N sesiones desde la entrada, frente a la de cualquier dia."""
    C = df['Close']
    t = t[t.entrada >= desde]
    filas = {}
    for h in horizontes:
        rs = [C.iloc[a + h] / pe - 1 for a, pe in zip(df.index.get_indexer(t.entrada), t.precio_e) if a + h < len(C)]
        base = (C.shift(-h) / C - 1)[C.index >= desde].dropna()
        filas[h] = dict(señal=np.mean(rs), pos_señal=np.mean(np.array(rs) > 0),
                        cualquier_dia=base.mean(), pos_cualquier_dia=(base > 0).mean())
    return pd.DataFrame(filas).T


def fmt(m):
    if not m['ops']:
        return 'sin operaciones'
    return (f"ops={m['ops']:3d}  aciertos={m['aciertos']:6.1%}  media/op={m['media_op']:6.2%}  PF={m['pf']:5.2f}  "
            f"CAGR={m['cagr']:6.2%}  maxDD={m['max_dd']:7.1%}  exposicion={m['exposicion']:5.1%}")


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--yahoo', help='simbolo de Yahoo, p. ej. ^GSPC')
    ap.add_argument('--csv', help='CSV con Date,Open,High,Low,Close')
    ap.add_argument('--desde', default='2000-01-01')
    ap.add_argument('--media', type=int, default=20)
    ap.add_argument('--k', type=float, default=2.0)
    ap.add_argument('--salida-csv', default=None, help='guardar aqui las operaciones')
    a = ap.parse_args()
    df = descargar_yahoo(a.yahoo) if a.yahoo else leer_csv(a.csv)
    print(f'Datos: {df.index[0].date()} a {df.index[-1].date()}  ({len(df)} sesiones)  desde={a.desde}\n')

    base = dict(P=a.media, K=a.k)
    variantes = [
        ('Principal: acumulados, salida a 20 sesiones', {}),
        ('Stop 2 velas + cierre bajo media (antes)', dict(salida='media', stop_formacion=True)),
        ('Salida solo por cierre bajo la media', dict(salida='media')),
        ('Objetivo banda superior + stop', dict(salida='banda', stop_formacion=True)),
        ('3 cierres SEGUIDOS (sin caducidad)', dict(modo='seguidos', caducidad=0, consumir=True)),
        ('Sin sobreventa previa (solo 2 velas + rotura)', dict(con_setup=False)),
    ]
    for nombre, kw in variantes:
        t, _ = simular(df, **base, **kw)
        print(f'{nombre:52s} {fmt(metricas(df, t, a.desde))}')
    m = metricas(df, *simular(df, **base)[:1], a.desde)
    print(f"{'Comprar y mantener':52s} CAGR={m['cagr_bh']:6.2%}  maxDD={m['max_dd_bh']:7.1%}\n")

    t, estado = simular(df, **base)
    print('Rentabilidad a N sesiones desde la entrada (version principal):')
    print((adelante(df, t, a.desde) * 100).round(2).to_string(), '\n')
    print('Estado en la ultima sesion:', estado, '\n')
    tt = t[t.entrada >= a.desde].copy()
    tt['ret'] = (tt.ret * 100).round(2)
    tt[['precio_e', 'precio_s']] = tt[['precio_e', 'precio_s']].round(2)
    print(tt.to_string(index=False))
    if a.salida_csv:
        tt.to_csv(a.salida_csv, index=False)
