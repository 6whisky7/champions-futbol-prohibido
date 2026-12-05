# LIVE y aviso de Kick

En `/admin/live`, selecciona el evento. Si tiene un cronómetro activo, aparece primero. LIVE muestra la última lectura, el marcador, el cronómetro, los controles de goles y pausa, y los accesos que ya existían para OBS e historial. Para iniciar, abre **Preparar alineaciones e iniciar** y confirma cuando estén listas. Los ayudantes conservan su alcance en el marcador de trabajo.

Las acciones de partido utilizan la misma RPC del control individual. Se envían al pulsar el botón y se recuperan con la misma referencia si se pierde la respuesta. Los intervalos aprobados en OPT-01 y la pausa por gol de 20 segundos siguen vigentes. Las fuentes OBS y sus rutas se conservan.

## Autorizar el mecanismo automático

Estado revisado el 5 de diciembre de 2026. Production tiene las credenciales sensibles de Kick configuradas y la automatización de `whiskyzc1` habilitada. La última sincronización oficial registrada terminó correctamente a las 11:17 de Costa Rica y el aviso estaba apagado en la revisión. El siguiente directo permitirá verificar las dos entregas reales: inicio y fin.

1. Crea o abre la aplicación del canal en Kick Developer y habilita webhooks con la URL pública `https://champions-futbol-prohibido.vercel.app/api/kick/webhook`. [Configuración oficial de Kick](https://github.com/KickEngineering/KickDevDocs/blob/main/events/introduction.md)
2. Añade `CFP_KICK_CLIENT_ID` y `CFP_KICK_CLIENT_SECRET` como variables privadas de **Production** en Vercel y vuelve a desplegar. La recepción utiliza también la clave de firma de servidor ya configurada para CFP, con un mensaje separado por propósito. [OAuth de aplicación](https://github.com/KickEngineering/KickDevDocs/blob/main/getting-started/generating-tokens-oauth2-flow.md)
3. Desde `/admin/kick`, pulsa **Conectar canal de Kick**. CFP busca el ID oficial de `whiskyzc1`, comprueba la suscripción y, si falta, registra exclusivamente `livestream.status.updated` v1. Después consulta el estado actual del canal. [API oficial de Kick](https://api.kick.com/swagger/doc.yaml)
4. Verifica una apertura y un cierre reales del canal y su última sincronización. Si se pierde una entrega, usa **Comprobar estado en Kick**. Puedes revisar la suscripción o pausar la automatización sin perder acceso al aviso manual.

El mecanismo mantiene una suscripción de estado para un canal. Las consultas a Kick se realizan al conectar, revisar la suscripción o sincronizar manualmente. Las visitas leen el aviso compartido de CFP. Si Kick elimina la suscripción por fallos de entrega continuados, **Revisar suscripción** comprueba si falta y vuelve a crearla. [Suscripciones](https://github.com/KickEngineering/KickDevDocs/blob/main/events/subscribe-to-events.md) · [Reintentos y entrega](https://github.com/KickEngineering/KickDevDocs/blob/main/events/webhook-security.md)

Cada webhook valida la firma RSA sobre los bytes originales, la fecha, el canal y la versión. Las entregas duplicadas y las de una emisión anterior no alteran el aviso. El estado se comparte entre visitantes y el navegador conserva la caché y el intervalo de lectura ya existentes. Si falta el evento de fin, el aviso automático caduca a las doce horas desde el inicio o se corrige con una consulta desde el panel. El aviso manual dura hasta cuatro horas. [Seguridad de webhooks de Kick](https://github.com/KickEngineering/KickDevDocs/blob/main/events/webhook-security.md)

## Evidencia

`scripts/verify-kick-status.mjs` verifica criptografía, permisos, canal, entregas desordenadas o repetidas, fin, fallo de API, recuperación y emergencia. Las pruebas con datos ficticios de competición usan PostgreSQL real. Los recorridos de navegador e integración de Kick usan Auth y respuestas del proveedor simulados. La autorización y la entrega real dependen de la aplicación oficial del canal.
