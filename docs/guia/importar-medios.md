# Importar medios

Arrastra archivos o carpetas al panel **Proyecto**, o usa **Archivo › Importar…** (`Ctrl+I`).

## Dejar, copiar o mover

![Diálogo de importación con las tres opciones: dejar, copiar o mover](/capturas/importar-opciones.png)

Cuando un archivo está fuera de la carpeta del proyecto, Viditor pregunta qué hacer:

| Opción | Efecto |
|--------|--------|
| **Dejar en su ubicación actual** | El proyecto hace referencia al archivo original. |
| **Copiar a la carpeta del proyecto** | Se copia a `media/`. El original no se toca. |
| **Mover a la carpeta del proyecto** | El archivo se traslada a `media/`. |

Marca **Recordar mi elección para este proyecto** para no volver a preguntar; puedes cambiarlo en el Inspector, en los ajustes del proyecto.

Si el nombre ya existe en `media/`, se agrega un sufijo: `clip (2).mp4`, `clip (3).mp4`…

## Carpetas

Las carpetas se importan recursivamente y crean una **bandeja** con su nombre en el panel Proyecto.

## Imagen desde el portapapeles

Si acabas de tomar una captura de pantalla (o copiaste una imagen), no necesitas guardarla desde otro programa: en el panel Recursos pulsa **+** › **Imagen desde el portapapeles**. Viditor guarda la imagen como PNG en la carpeta `media/` del proyecto, con el nombre `Captura AAAA-MM-DD HH-MM-SS.png`, y la agrega a los recursos ya seleccionada. Si el portapapeles no tiene una imagen, te avisa.

## Revincular medios faltantes

Si un archivo ya no está en su sitio, el medio aparece con una alerta roja. Pulsa **Revincular…**, elige el archivo y Viditor revinculará también los demás faltantes que estén en esa carpeta. Más detalles en [Solución de problemas](/guia/solucion-de-problemas).

## Tras importar

Viditor analiza cada archivo con FFprobe y genera su miniatura en segundo plano; el progreso aparece en la barra de estado.
