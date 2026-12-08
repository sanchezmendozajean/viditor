# Línea de tiempo

![Espacio de edición: biblioteca, monitor, inspector y línea de tiempo con una transición, un marcador y fotogramas clave](/capturas/edicion.png)


La línea de tiempo muestra las pistas de **video** (arriba) y de **audio** (abajo). Un proyecto nuevo trae **V1, V2, A1 y A2**. Las pistas de video contienen el audio de sus clips.

## Agregar clips

- **Doble clic** en un medio del panel Proyecto: lo agrega al final de V1 (o de A1 si es audio).
- **Arrastrar** un medio del panel Proyecto (o archivos desde el explorador) a una pista. Los videos e imágenes solo entran en pistas de video y el audio en pistas de audio.
- Al soltar sobre otro clip se **sobrescribe** lo que hay debajo; mantén `Ctrl` para **insertar** y desplazar lo posterior.

## Editar clips

| Operación | Cómo |
|-----------|------|
| Seleccionar | Clic; `Ctrl`+clic alterna; `Mayús`+clic suma; arrastrar en un fondo de pista dibuja una marquesina |
| Mover | Arrastrar (con imán). `Alt`+arrastrar duplica |
| Recortar | Arrastrar el borde izquierdo o derecho. Está limitado por la duración del medio y por los clips vecinos |
| Dividir | Herramienta **Cuchilla** (`C`) y clic, o `Ctrl+K` en el cabezal |
| Eliminar | `Supr` deja un hueco; `Mayús+Supr` cierra el hueco |
| Eliminar hueco | Clic derecho en el hueco › *Eliminar hueco* |
| Recortar al cabezal | `Q` (inicio) y `W` (final), con cierre de hueco |
| Deshabilitar | `Mayús+E` |
| Separar audio | Clic derecho › *Separar audio* |
| Copiar y pegar propiedades | Clic derecho en un clip › *Copiar propiedades*; luego, en otro clip (o en varios seleccionados) › *Pegar propiedades* |

Los clips **no pueden solaparse** en una misma pista.

### Copiar propiedades de un clip a otro

*Copiar propiedades* deja en el portapapeles del sistema un **JSON de texto** con cómo se ve y suena el clip: posición, tamaño, escala, rotación, volteo, anclaje, recorte, opacidad, desvanecimientos y audio (volumen, silencio y fundidos). *Pegar propiedades* lo aplica al clip donde hagas clic derecho, o a todos los seleccionados si ese clip está entre ellos.

No se copian la posición ni la duración del clip, el medio, las **pausas**, los fotogramas clave ni el contenido de textos y formas. Si el clip destino tenía animada una propiedad que llega en el JSON, esa animación se quita para que se vea el valor pegado. Como es texto, también puedes guardarlo en un archivo o editarlo a mano: basta con que conserve `"kind": "viditor-clip-properties"` y las propiedades que quieras cambiar.

## Pausar un clip mientras otro avanza

Una **pausa** detiene un clip en un instante: la imagen se queda quieta, el audio de ese clip calla y las demás pistas siguen avanzando. Pasada la pausa, el clip continúa donde se detuvo.

Para crear una:

- Clic derecho sobre el clip, en el punto que quieres detener › *Agrega una pausa aquí*; o
- Selecciona el clip, coloca el cabezal sobre él y, en el Inspector, abre **Pausas** › *Pausas…* y pulsa *Agregar una pausa en la posición del cabezal*.

Una pausa nueva dura 1 s. La ventana **Pausas** se puede mover dentro de la ventana principal y muestra las pausas del clip seleccionado (al elegir otro clip, cambia la lista). Cada pausa tiene *Desde* (el instante de la línea de tiempo en que se detiene) y *Dura* (cuánto); también puedes ir a ella con el cabezal o quitarla.

Una pausa **alarga el clip** y **empuja hacia la derecha a los clips que lo siguen en su misma pista**; los clips de otras pistas no se mueven. Al quitarla o acortarla, los siguientes vuelven. En la línea de tiempo se ve como una banda rayada con el símbolo de pausa.

Solo los clips de video y de audio admiten pausas, y no pueden ir dentro de una transición ni sobre otra pausa.

## Pistas

Cada cabecera tiene: asa **⋮⋮** para reordenar arrastrando (las pistas de video solo entre video y las de audio entre audio), nombre editable con doble clic, ocultar, bloquear, silenciar y solo. Las pistas de audio incluyen un control de volumen. Arrastra el borde inferior de una cabecera para cambiar su altura. El clic derecho abre el menú de pista: agregar arriba o abajo, duplicar, eliminar y contraer.

::: tip Orden de composición
Cambiar el orden de las pistas de video cambia el orden en que se componen: la de más arriba queda al frente.
:::

## Deshacer y rehacer

Todo cambio es un comando: `Ctrl+Z` deshace y `Ctrl+Shift+Z` (o `Ctrl+Y`) rehace, sin límite. Un arrastre continuo cuenta como un solo comando.

## Navegación

| Acción | Atajo |
|--------|-------|
| Frame anterior / siguiente | `←` / `→` (`Mayús`: 5 frames) |
| Borde de clip anterior / siguiente | `↑` / `↓` |
| Inicio / fin | `Home` / `End` |
| Agregar marcador | `M` |
| Zoom | `Alt`+rueda, `+` / `-`, `\` ajusta todo |
| Herramientas | `V` selección, `C` cuchilla, `H` mano |
| Imán | `S` |

## Marcadores

`M` agrega un marcador en el cabezal (aparece como una banderita amarilla en la regla). **Doble clic** sobre un marcador para ponerle nombre; **clic derecho** para ir a él, renombrarlo, cambiarle el color o eliminarlo. Los comandos *Ir al marcador anterior / siguiente* están en la paleta (`Ctrl+Mayús+P`) y en el menú **Secuencia**. Los marcadores también hacen de imán al mover y recortar clips.

Arrastra sobre la regla para mover el cabezal. El timecode usa el formato `HH:MM:SS:FF`.
