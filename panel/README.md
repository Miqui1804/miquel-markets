# Miquel Markets · Panel

App instalable (PWA) con lo que se consulta a diario: **los sistemas, los screeners y la amplitud**.

Dirección: https://miqui1804.github.io/miquel-markets/panel/

## Qué tiene

- **Sistemas:** resumen con el semáforo y el estado de cada sistema (y el aviso del botón del pánico si está
  activo); Fantastic 4, 7 Samurai y Octomomentum con su cartera, candidatos y métricas del backtest;
  Rotación estacional, Cobertura €/$ y Cartera combinada.
- **Screeners:** los screeners US del Dashboard de Screeners (Banderas, Taza con asa, RSC Mansfield…) y los
  candidatos de AmiBroker de cada sistema. Tablas ordenables, buscador y gráfico de TradingView al tocar un ticker.
- **Amplitud:** semáforo, lectura de cada indicador del NYSE (verde / ámbar / rojo, con el valor de la sesión
  anterior) y los gráficos de 3 meses a 2 años.

## De dónde salen los datos

El panel **no tiene datos propios**. Cada vez que se abre lee:

- `../index.html` (la web): las constantes de datos (`POS_*`, `CAND_*`, `ROTACION`, `COBERTURA`, `COMBINADO`,
  `PANICO`, `BREADTH`, `MA_BREADTH`, `MARKET`, `BACKTEST`…) y los textos de cada sistema (`#view-<sistema>`).
- La configuración de los screeners, que está en la web entre `const SD_SRC=` y `function sdMeta(`.
- Las filas de los screeners, del Dashboard de Screeners (`miqui1804.github.io/screener-dashboard`).

Así que **basta con actualizar la web como siempre**: el panel muestra lo nuevo al abrirlo o al tocar el botón de
recargar. Si se cambia el nombre de una constante, o se quitan esos dos marcadores de los screeners, hay que
cambiarlo también en `panel/index.html`.

Sin conexión enseña los últimos datos que leyó (lo guarda su service worker, `panel/sw.js`).

## Instalarla en el móvil

- **iPhone (Safari):** abrir la dirección → botón Compartir → «Añadir a pantalla de inicio».
- **Android (Chrome):** abrir la dirección → menú ⋮ → «Instalar aplicación» (o «Añadir a pantalla de inicio»).

Manteniendo pulsado el icono salen accesos directos a Sistemas, Screeners y Amplitud. También se puede enlazar
una pestaña concreta: `panel/#sistemas/f4`, `panel/#screeners/taza`, `panel/#amplitud`.

## App nativa

La app de `app/` abre la web completa. Si se prefiere que abra el panel, basta con cambiar `server.url` en
`app/capacitor.config.json` a la dirección del panel.
