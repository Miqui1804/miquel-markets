# Rebote fiable (método de Cárpatos)

Sistema de rebote del S&P 500 que José Luis Cárpatos explica en dos vídeos:

- [Gobiernos rescatan bolsas · 28/11/2026, min 47:06](https://youtu.be/BDt9ZMxJUyQ?t=2826): explicación completa.
- [¿Se repite el año 2000? · 12/12/2026, min 41:17](https://youtu.be/_FybZdXZOKc?t=2477) y [min 1:07:34](https://youtu.be/_FybZdXZOKc?t=4054): repaso y qué cuenta como vela "totalmente fuera".

## Reglas

1. **Sobreventa previa.** Al menos **3 cierres por debajo de la banda inferior** (media de 20 − 2 desviaciones estándar).
   Sin esto, no hay sistema.
2. **Señal.** **Dos velas consecutivas totalmente por encima de la media de 20**: el mínimo de cada una queda por encima de la media y ni el cuerpo ni la mecha la tocan.
   Se **compra al romper el máximo de esas dos velas**, con una orden stop en ese máximo.
3. **Salida.** Él no la define: pide un stop rápido y salir si el precio vuelve por debajo de la media.
   Se ha implementado así: **stop en el mínimo de las dos velas + cierre por debajo de la media**.

### Decisiones propias (no las dice en el vídeo)

| Duda | Decisión | Por qué |
|---|---|---|
| ¿3 cierres seguidos o acumulados? | **Acumulados**: 3 cierres dentro de una ventana de 20 sesiones | Con "seguidos", el sistema no se activa en marzo ni en noviembre de 2026: hubo 6 cierres bajo la banda, pero alternos. Sus propios ejemplos solo cuadran con "acumulados". |
| ¿Cuánto dura el setup? | **40 sesiones desde el último cierre bajo la banda** | Si no caduca nunca, se acaban comprando rebotes meses después de la sobreventa. Con 20 o 60 sesiones los resultados son parecidos. |
| ¿Si salta el stop, se puede volver a entrar? | **Sí**, mientras el setup siga vigente | Así se recoge la entrada de mayo de 2025 (5.625 → 6.238): la primera señal, del 29/04, se paró al día siguiente. |

Todo es configurable con los parámetros del AFL.

## Archivos

- `rebote_carpatos.afl` contiene el sistema para AmiBroker:
  - **Backtest**: ejecución en la misma barra, con precio de la orden stop, 100 % del capital y 0,05 % de comisión por lado.
  - **Exploración**: muestra las señales y el estado de la última sesión.
  - **Gráfico**: sombrea la zona con el setup armado y marca el nivel de rotura y el stop.
- `backtest_rebote.py` es la misma lógica, barra a barra, en Python. Se ejecuta con `python3 backtest_rebote.py --yahoo ^GSPC` o con `--csv export.csv`.
- `operaciones_spx_2000_2026.csv` es la lista de operaciones del backtest, para comparar con lo que salga en AmiBroker.

## Resultados (S&P 500 spot, datos de Yahoo hasta el 11/12/2026, 0,05 % por lado)

| 2000–2026 | Ops | Aciertos | Media/op | PF | CAGR | Máx. DD | Exposición |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Principal** (acumulados, stop 2 velas + cierre bajo la media) | 78 | 50 % | +0,85 % | 2,08 | 2,3 % | −17 % | 20 % |
| Salida solo por cierre bajo la media | 71 | 56 % | +0,92 % | 1,97 | 2,3 % | −20 % | 21 % |
| Salida a las 20 sesiones | 79 | 76 % | +1,36 % | 2,32 | 3,8 % | −20 % | 23 % |
| 3 cierres **seguidos** | 36 | 39 % | +0,17 % | 1,15 | 0,2 % | −17 % | 7 % |
| **Sin sobreventa previa** (solo 2 velas + rotura) | 216 | 32 % | +0,11 % | 1,12 | 0,6 % | −35 % | 44 % |
| Comprar y mantener | | | | | 6,0 % | −57 % | 100 % |

Desde 1970 el resultado es parecido: 147 operaciones, PF 1,93 y +0,83 % de media por operación.

Con la media de 50 y la de 100 también funciona, aunque con menos operaciones y más lento:

- Media de 50: 52 operaciones, PF 1,84.
- Media de 100: 27 operaciones, PF 3,02.

En el **Nasdaq 100** (2000–2026):

- Con 2 desviaciones: 78 operaciones, PF 2,01, +1,23 % de media por operación.
- Con 2,5 desviaciones, como propone él: solo 10 operaciones, PF 3,95.

### Rentabilidad tras la señal frente a cualquier día (S&P, 2000–2026)

| Sesiones | Tras la señal | % positivas | Cualquier día | % positivas |
|---:|---:|---:|---:|---:|
| 5 | +0,35 % | 71 % | +0,15 % | 57 % |
| 20 | +1,23 % | 72 % | +0,59 % | 63 % |
| 60 | +1,78 % | 68 % | +1,79 % | 67 % |
| 120 | +2,04 % | 62 % | +3,65 % | 70 % |

## Conclusiones

- **La sobreventa previa es lo que hace funcionar el sistema.** Con las mismas dos velas y la misma rotura, pero sin exigir sobreventa, el PF baja de 2,1 a 1,1. Esto confirma lo que dice él: entrar solo por cruzar la media de 20 no sirve.
- **Es una señal de rebote a corto plazo, no de suelo.** La ventaja está en las 5–20 sesiones siguientes. A 60–120 sesiones no supera a comprar cualquier día.
- Con solo 78 señales, la ventaja a 20 sesiones **no es estadísticamente sólida**: p ≈ 0,11 en una prueba de remuestreo frente a días al azar.
- No gana a comprar y mantener en rentabilidad total: está invertido el 20 % del tiempo. A cambio, la caída máxima es de −17 % frente a −57 %.
- Sus ejemplos se reproducen:
  - Entrada el 10/04/2026 a 6.839, que luego tocó 7.600.
  - Entrada el 01/05/2025 a 5.625, que luego llegó a 6.700.
  - En diciembre de 2026, una sola vela fuera de la media (el 02/12) y ninguna segunda.

## Estado al 11/12/2026

- **Setup armado.** El último cierre bajo la banda fue el 20/11/2026; el setup sigue vigente hasta mediados de enero.
- **Sin señal.** La media de 20 está en 7.267,5. Hacen falta dos velas con el mínimo por encima de la media y después romper el máximo de las dos.
- Ojo con los datos: en Yahoo, el precio de apertura del índice anterior a 2007 es el cierre del día anterior. Afecta poco, porque las entradas y salidas usan máximos, mínimos y cierres.
