# Póster de campeón

La descarga vertical sigue usando la plantilla pública del campeón y `ImageResponse`. El PNG mide 1080 × 1920. La composición usa los tres nombres inscritos como titulares y coloca al capitán en el centro cuando está identificado. El marcador, el finalista y la ruta se obtienen del cuadro oficial. Las resoluciones administrativas conservan su identificación.

## Biblioteca

- `public/champions-assets/celebrations/` contiene 48 escenas RGBA de 948 × 532 y una escena neutra de respaldo. Cada archivo se identifica por el ID estable del escudo, por ejemplo `17.png`. Los PNG incluyen los personajes, uniformes, emblemas y trofeo. El póster añade los textos por separado.
- `public/champions-assets/players-v3.png` es la pose transparente compartida. Incluye los dedos como primer plano y deja libre el hueco donde encaja el render oficial del V03. `players-base.png` conserva la ilustración anterior.
- `public/champions-assets/stadium.jpg` es el estadio neutro. El póster compone dos capas de iluminación y el confeti según la paleta.
- `public/graficas/trofeo-v03-celebracion.png` es la copia RGBA del render oficial V03. El modelo GLB y la imagen de portada se conservan como recursos separados.

La tercera pasada compone el V03 detrás de los dedos de la ilustración. Las palmas sostienen el pedestal. La pose evita la deformación de píxeles que usaba la versión anterior. También incorpora nuevas expresiones, puños ribeteados y cuello en V. Las camisetas conservan el tejido y los pliegues e integran los escudos en el pecho derecho con borde y sombra de contacto.

`src/lib/champion-kit-designs.json` asigna por escudo una de las 12 familias. Se incluyen bastones verticales, bandas horizontales, diagonal, rayo, rombos, trama cruzada, bloque de pecho, costados, panel de mangas, eje central, pulso en V y circuito. Los tres personajes usan la misma familia y paleta para cada escudo.

## Agregar o ajustar una variante

1. Consulta el ID y el archivo del escudo en `public/escudos/catalogo.json`.
2. Ajusta los dos colores en `src/lib/champion-crest-colors.json` y elige el diseño en `src/lib/champion-kit-designs.json`.
3. Con Python, Pillow y NumPy, ejecuta `python scripts/build-champion-celebrations.py 17` para regenerar un solo ID. Con `--output ruta-local` puedes probar el PNG en una carpeta aparte. Al omitir el ID se regeneran las 48 escenas y el respaldo.
4. También puedes incorporar una ilustración propia sustituyendo el PNG de ese ID. Usa 948 × 532 con canal alfa, tres figuras alineadas a la izquierda, centro y derecha, y el trofeo oficial. Mantén los nombres, el marcador y el estadio fuera del PNG.
5. Ejecuta `npm run check:assets` y revisa una descarga vertical.

## Alcance

Las escenas son ilustraciones 3D estilizadas. La prueba anterior resolvió un retrato público de control de Roblox, mientras que el evento de Barcita devolvió cero retratos utilizables. La API pública ofrece miniaturas estáticas. La variante de objetos 3D exige autenticación y por sí sola no proporciona una pose de celebración con uniformes CFP. La biblioteca elimina la consulta de avatares durante la descarga. Los nombres de Roblox del póster sí proceden de la inscripción pública. [Roblox Creator Hub](https://create.roblox.com/docs/cloud/reference/features/avatars)

La descarga pública mantiene la visibilidad habitual de eventos. «Super Evento (TEST)» se verificó porque su registro finalizado es público. Los ensayos de formatos y datos extremos se pueden ejecutar con objetos de torneo ficticios fuera de la base de datos.
