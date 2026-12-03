# Rediseño de la administración CFP

## Auditoría de partida

| Prioridad | Pantalla y problema observado | Intervención |
| --- | --- | --- |
| Alta | Torneo. La portada del panel repetía el nombre y mostraba ocupación e historial, pero no decía qué partido seguía ni cuánto quedaba por disputar. | Una vista de la jornada, accesos operativos y los contadores del evento. |
| Alta | Cabecera y navegación. Resultados y LIVE quedaban en un grupo cerrado. Cambiar de evento desde un partido conservaba el identificador del partido anterior. | Grupos visibles, estado activo por ruta y cambio de evento hacia su calendario. |
| Alta | Control del partido, LIVE y alineaciones. Los controles y ayudas competían en la misma superficie. | Marcador separado de verificaciones, acciones existentes conservadas y contraste de los estados de conexión. |
| Alta | Calendario, resultados, clasificación y eliminatorias. Densidad desigual y superficies similares. | Partidos alineados, estados con texto y color, recursos originales y una tabla con desplazamiento propio. |
| Media | Eventos, crear y editar, visibilidad, archivo, papelera y jornadas. Listas sin estructura visual y formularios con una jerarquía irregular. | Filas con estado y acciones, pasos ordenados, campos y botones consistentes. |
| Media | Solicitudes, equipos, espera y rechazo. Acciones que se pierden entre detalles y estados difíciles de distinguir. | Filtros y estados visibles, lista y detalle legibles, botones diferenciados. |
| Media | Privacidad, exportaciones e historial. Exceso de ancho en listas y acciones poco separadas. | Superficies de lectura, desbordamiento limitado a tablas y confirmaciones preservadas. |
| Media | Rendimiento. El marco y varias páginas pedían por separado la misma lista de eventos. | Compartir la lectura dentro de la solicitud autenticada, enviar al menú solo sus campos y consultar sus destinos al abrirlos. |

El panel utiliza el azul marino y la copa del PR #37. El contenido trabaja sobre superficies frías y blancas con bordes discretos. La jornada y los dos equipos del próximo partido son el centro del resumen. LIVE conserva la superficie oscura de operación. Los ensayos que escriben datos utilizan eventos y usuarios ficticios en servicios locales.
