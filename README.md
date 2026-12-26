Miquel Markets

Web: https://miqui1804.github.io/miquel-markets/

App de iOS y Android: ver [app/README.md](app/README.md).

## Avisos por Telegram

GitHub Actions (workflow **Avisos por Telegram**) avisa por Telegram:

- **Cada actualización de la web:** comprueba en un navegador que la página carga sin errores y manda un resumen
  (título del cambio, semáforo, sentimiento y fecha de cada bloque de datos). Si la web queda rota, manda el error.
  Si la actualización trae una sesión nueva de amplitud y la web está bien, manda además el **resumen de amplitud
  al grupo** (solo si existe el secret `TELEGRAM_CHAT_ID_GRUPO`; ver *Enviar a un grupo*).
- **Cada mañana, de lunes a sábado (10:23 UTC):** avisa si algún bloque de datos no es del último día de mercado.
  Los datos semanales (mercado, sectores, rotación) se comprueban los lunes. Si todo está al día, no manda nada.
- **Cuando actualizas el semáforo de una semana nueva:** manda al grupo el **resumen semanal**: semáforo (y el de
  la semana anterior), qué entra y qué sale el lunes en cada sistema, rotación estacional, cobertura €/$ y los tres
  sectores e industrias más fuertes de la semana. Sale con los datos de los sistemas que haya en la web en ese
  momento: si los actualizas aparte, hazlo antes o en la misma subida que el semáforo.
- **Cada domingo (10:47 UTC, 11:47 en invierno):** te avisa a ti si el semáforo aún no es de la última semana de
  mercado, o si lo es pero no consta que el resumen semanal saliera al grupo. Si todo está bien, no manda nada.
- **Si falla la compilación de la app** en `main`.
- **A mano o desde un agente:** Actions → *Avisos por Telegram* → *Run workflow*. Se elige:
  - **Qué enviar:** *texto* (el que escribas; vacío envía un mensaje de prueba), *resumen de amplitud*
    (última sesión frente a la anterior), *resumen semanal* o *buscar grupos* (ver abajo).
  - **Destino:** *yo*, *grupo* o *yo y grupo*.

Si Telegram falla un momento (error 5xx, sin respuesta o demasiados mensajes), cada envío se intenta hasta tres veces;
en algún caso raro, el mensaje puede salir repetido. Que no te llegue a ti el resultado de la comprobación no impide los
mensajes al grupo; si la web tiene errores, al grupo no se manda nada.

El resumen de amplitud lleva delante de cada indicador un punto con la misma valoración que la web
(🟢 a favor · 🟠 neutral · 🔴 en contra):

| Indicador | 🟢 | 🟠 | 🔴 |
|---|---|---|---|
| Avances netos | positivos | cero | negativos |
| ADn | por encima de 80 | entre 20 y 80 | por debajo de 20 |
| McClelland | ≥ 0, o vuelve a cruzar −100 al alza | ≤ −100 (zona de rebotes) | entre −100 y 0 |
| NH-NL acumulado | sobre su media de 50 | — | bajo su media |
| Línea AD | sobre su SMA 150 | — | bajo su SMA 150 |
| Nuevos máximos / mínimos | más máximos | — | más mínimos |

### Enviar a un grupo

1. En Telegram, añade tu bot al grupo como miembro y escribe `/start` en el grupo.
2. Antes de que pasen 24 horas: Actions → *Avisos por Telegram* → *Run workflow* → *buscar grupos*.
   El bot te manda **solo a ti** el nombre y el Id de cada grupo en el que está (el Id empieza por `-`).
3. Crea el secret `TELEGRAM_CHAT_ID_GRUPO` con ese Id (como en el paso 4 de abajo).
4. Ya puedes elegir *grupo* o *yo y grupo* como destino.

Si el grupo pasa a supergrupo, Telegram le cambia el Id: repite los pasos 2 y 3.

**Grupo con temas.** Los mensajes al grupo van al tema cuyo número esté en `TELEGRAM_TEMA_GRUPO`
(variable del repositorio en Settings → Secrets and variables → Actions → *Variables*, o el valor por defecto
escrito en `.github/workflows/avisos-telegram.yml`). Sin número, van a *General*. Para saber el número,
escribe `/start@MiquelMarkets_bot` dentro del tema y lanza *buscar grupos*: el registro y el mensaje que
te llega muestran cada tema con su número. También sale en el enlace del tema: `t.me/c/…/NÚMERO`.

### Configurarlo (una sola vez)

1. En Telegram, abre **@BotFather**, escribe `/newbot` y sigue los pasos. Te dará un *token*.
2. Escribe cualquier mensaje a tu bot nuevo, para que pueda escribirte.
3. Abre **@userinfobot**: te dice tu *Id* numérico.
4. En GitHub → **Settings → Secrets and variables → Actions → New repository secret**, crea:
   - `TELEGRAM_BOT_TOKEN`: el token de BotFather.
   - `TELEGRAM_CHAT_ID`: tu Id.
5. Pruébalo: **Actions → Avisos por Telegram → Run workflow**.

Sin esos dos secrets el workflow sigue comprobando la web, pero no envía nada. El token no debe escribirse
nunca en el código ni en un chat.

El código está en `.github/avisos/`. Los festivos de la Bolsa de Nueva York están en `avisos.mjs` (2026 y 2027)
y hay que ampliarlos cada año.
