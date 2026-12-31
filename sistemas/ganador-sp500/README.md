# Comprar al ganador del S&P 500

Backtest aproximado, de 2000 a 2026, del [post de @PakBenikasim del 28/12/2026](https://x.com/PakBenikasim/status/2137539687363281025), que parte de una idea de @gurgavin.

## Reglas

1. Al cierre de cada año, ordenar los valores del S&P 500 por rentabilidad.
2. En enero, comprar el primero (o los tres primeros a partes iguales) y mantener todo el año.
3. Con stop: si salta, el dinero queda en liquidez hasta enero.

Decisiones propias, porque el post no las detalla: compra en la apertura de la primera sesión de enero, stop comprobado al cierre y vendido en la apertura siguiente, liquidez al 0 %, 0,1 % de coste por lado, dividendos incluidos y sin impuestos.

## Resultados (1.000 $, del 03/01/2000 al 30/12/2026)

| Sistema | Final | Anual | Máx. DD |
|---|---:|---:|---:|
| S&P 500 con dividendos | 8.158 $ | 8,1 % | −55 % |
| 1 ganador sin stop | 16.829 $ | 11,0 % | −98 % |
| 1 ganador, stop fijo 35 % (Gurgavin) | 271.710 $ | 23,1 % | −74 % |
| 1 ganador, fijo 25 % + móvil 45 % (el del post) | 340.883 $ | 24,1 % | −70 % |
| 3 ganadores sin stop | 36.491 $ | 14,3 % | −91 % |
| 3 ganadores, móvil 50 % (el del post) | 64.150 $ | 16,7 % | −82 % |

![Evolución y sensibilidad al stop](resultado.png)

## Conclusiones

- **El stop del 25 % está ajustado al pasado.** Si salta en intradía en vez de al cierre, los 340.883 $ se quedan en 8.669 $, como el S&P 500. Tesla 2021 tocó −25,0 % en intradía y acabó en +59 %; Cabot 2012, Southwest 2015 y Netflix 2016 se quedaron en −24 % a cierre.
- **El stop del 35 % es más sólido.** Da 271.710 $ al cierre y 302.833 $ en intradía.
- **Todo se gana al final.** De 2000 a 2009 el sistema del post pierde un 6,9 % anual (S&P 500: −0,9 %). Sigue por debajo de los 1.000 $ iniciales hasta mayo de 2017 y por detrás del S&P 500 hasta marzo de 2019.
- **Depende de pocas operaciones.** Sin las tres mejores (Nvidia 2024, AMD 2019 y Palantir 2025) quedan 20.075 $; sin las cinco mejores, 4.546 $.
- Bate al S&P 500 en 15 de 27 años.

### Sensibilidad (final de 1.000 $, 1 ganador)

| Prueba | Fijo 25 % + móvil 45 %, cierre | Ídem, intradía | Fijo 35 %, cierre | Fijo 35 %, intradía |
|---|---:|---:|---:|---:|
| Base | 340.883 | 8.669 | 271.710 | 302.833 |
| Comprar al cierre del 31/12 | 193.296 | 74.913 | 265.434 | 292.736 |
| Dynegy como ganador de 2000 | 321.307 | 8.549 | 178.046 | 200.135 |
| Sandisk como ganador de 2025 | 725.782 | 18.491 | 381.612 | 425.325 |

- **Dynegy 2000:** S&P publica +361 %, sin ajustar el canje de 0,69 acciones de su fusión con Illinova. Ajustado es +218 %, por detrás de Reebok (+234 %).
- **Sandisk 2025:** subió un 559 %, pero cotiza desde febrero de 2025. Por defecto solo cuentan las que cotizaban todo el año; `--parciales` las incluye.

## Datos y límites

- **Composición del índice:** [fja05680/sp500](https://github.com/fja05680/sp500), con los miembros y tickers de cada fecha.
- **Precios:** Yahoo para las que cotizan; EODHD para 19 empresas deslistadas. Los precios de EODHD no se guardan aquí.
- **Ranking:** faltaban precios de unos 520 tickers del índice (sobre todo de antes de 2010). No se han descargado todos: se han buscado los que podían entrar en el top 3 de su año. Los mayores ganadores coinciden con la [lista de S&P publicada por Visual Capitalist](https://www.visualcapitalist.com/top-sp-500-stocks-by-annual-returns/), pero algún tercer puesto podría cambiar.
- **Aproximados:** Sprint PCS en 2000 y Dynegy en 2001 están reconstruidos con los máximos y mínimos trimestrales de sus informes 10-K. Solo afectan a la variante de 3 ganadores.
- **Comprobación:** la rentabilidad de 2026 al 24/12 sale igual que en el post (Moderna +750,7 %, Sandisk +194,8 %).
- No se reproduce el tramo 1971–1999 del post.

## Archivos

- `ganadores.csv`: top 3 de cada año con su rentabilidad y la fuente.
- `backtest_ganador.py`: `python3 backtest_ganador.py --deslistadas carpeta_csv --sensibilidad`. Los CSV de las deslistadas (`date,open,high,low,close,adjusted_close`) pueden salir de EODHD, Norgate o AmiBroker.
- `operaciones_2000_2026.csv`: operaciones de las variantes principales.
