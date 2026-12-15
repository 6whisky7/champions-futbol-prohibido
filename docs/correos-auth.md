# Correos de acceso

Las plantillas de confirmación y recuperación están en `supabase/templates`. Los mensajes se leen en español y enlazan a instrucciones en inglés. La página en inglés no recibe datos de cuenta ni el enlace personal. La operación se realiza con el botón del correo original y `{{ .ConfirmationURL }}`.

| Plantilla | Asunto |
|---|---|
| Confirmación | Confirma tu correo · Champions Fútbol Prohibido |
| Recuperación | Recupera tu acceso · Champions Fútbol Prohibido |

La imagen PNG procede del trofeo V03. Si el lector de correo bloquea imágenes, conserva el nombre del torneo y el botón.

Publicar y verificar `/correo/english.html` y `/correo/trofeo.png` antes de sustituir las dos plantillas en Supabase. Mantener la confirmación de correo, SMTP de Brevo, el retorno de Mi cuenta y el callback de Administración. Probar el primer correo con un buzón de ensayo independiente.
