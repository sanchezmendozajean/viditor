<script setup lang="ts">
import { computed } from 'vue'
import folder from 'lucide-static/icons/folder.svg?raw'
import folderOpen from 'lucide-static/icons/folder-open.svg?raw'
import folderPlus from 'lucide-static/icons/folder-plus.svg?raw'
import plus from 'lucide-static/icons/plus.svg?raw'
import x from 'lucide-static/icons/x.svg?raw'
import minus from 'lucide-static/icons/minus.svg?raw'
import square from 'lucide-static/icons/square.svg?raw'
import copy from 'lucide-static/icons/copy.svg?raw'
import search from 'lucide-static/icons/search.svg?raw'
import link from 'lucide-static/icons/link.svg?raw'
import pencil from 'lucide-static/icons/pencil.svg?raw'
import trash from 'lucide-static/icons/trash-2.svg?raw'
import unlink from 'lucide-static/icons/unlink.svg?raw'
import alert from 'lucide-static/icons/triangle-alert.svg?raw'
import film from 'lucide-static/icons/film.svg?raw'
import music from 'lucide-static/icons/music.svg?raw'
import image from 'lucide-static/icons/image.svg?raw'
import grid from 'lucide-static/icons/layout-grid.svg?raw'
import list from 'lucide-static/icons/list.svg?raw'
import help from 'lucide-static/icons/circle-question-mark.svg?raw'
import save from 'lucide-static/icons/save.svg?raw'
import download from 'lucide-static/icons/download.svg?raw'
import video from 'lucide-static/icons/video.svg?raw'
import eye from 'lucide-static/icons/eye.svg?raw'
import eyeOff from 'lucide-static/icons/eye-off.svg?raw'
import lock from 'lucide-static/icons/lock.svg?raw'
import unlock from 'lucide-static/icons/lock-open.svg?raw'
import vol from 'lucide-static/icons/volume-2.svg?raw'
import volOff from 'lucide-static/icons/volume-x.svg?raw'
import grip from 'lucide-static/icons/grip-vertical.svg?raw'
import pointer from 'lucide-static/icons/mouse-pointer-2.svg?raw'
import razor from 'lucide-static/icons/scissors.svg?raw'
import hand from 'lucide-static/icons/hand.svg?raw'
import magnet from 'lucide-static/icons/magnet.svg?raw'
import right from 'lucide-static/icons/chevron-right.svg?raw'
import down from 'lucide-static/icons/chevron-down.svg?raw'
import flag from 'lucide-static/icons/flag.svg?raw'
import play from 'lucide-static/icons/play.svg?raw'
import pause from 'lucide-static/icons/pause.svg?raw'
import skipBack from 'lucide-static/icons/skip-back.svg?raw'
import skipFwd from 'lucide-static/icons/skip-forward.svg?raw'
import left from 'lucide-static/icons/chevron-left.svg?raw'
import rightArrow from 'lucide-static/icons/chevron-right.svg?raw'
import locate from 'lucide-static/icons/locate.svg?raw'
import locateFixed from 'lucide-static/icons/locate-fixed.svg?raw'
import filePlus from 'lucide-static/icons/file-plus.svg?raw'
import logOut from 'lucide-static/icons/log-out.svg?raw'
import undo from 'lucide-static/icons/undo-2.svg?raw'
import redo from 'lucide-static/icons/redo-2.svg?raw'
import popout from 'lucide-static/icons/external-link.svg?raw'
import crop from 'lucide-static/icons/crop.svg?raw'
import boxSelect from 'lucide-static/icons/box-select.svg?raw'
import settings from 'lucide-static/icons/settings.svg?raw'
import arrowStart from 'lucide-static/icons/arrow-left-to-line.svg?raw'
import arrowEnd from 'lucide-static/icons/arrow-right-to-line.svg?raw'
import reset from 'lucide-static/icons/rotate-ccw.svg?raw'
import maximize from 'lucide-static/icons/maximize.svg?raw'
import sparkles from 'lucide-static/icons/sparkles.svg?raw'
import upload from 'lucide-static/icons/upload.svg?raw'
import bookOpen from 'lucide-static/icons/book-open.svg?raw'
import keyboard from 'lucide-static/icons/keyboard.svg?raw'
import paste from 'lucide-static/icons/clipboard-paste.svg?raw'
import repeat from 'lucide-static/icons/repeat.svg?raw'
import textIcon from 'lucide-static/icons/type.svg?raw'
import ruler from 'lucide-static/icons/ruler.svg?raw'
import alignLeft from 'lucide-static/icons/align-left.svg?raw'
import alignCenter from 'lucide-static/icons/align-center.svg?raw'
import alignRight from 'lucide-static/icons/align-right.svg?raw'
import bold from 'lucide-static/icons/bold.svg?raw'
import italic from 'lucide-static/icons/italic.svg?raw'
import rectangle from 'lucide-static/icons/rectangle-horizontal.svg?raw'
import loader from 'lucide-static/icons/loader-circle.svg?raw'

const icons = { loader, ruler, text: textIcon, rectangle, alignLeft, alignCenter, alignRight, bold, italic, folder, 'folder-open': folderOpen, 'folder-plus': folderPlus, plus, x, minus, square, copy, search, link, pencil, trash, unlink, alert, film, music, image, grid, list, help, save, download, video, eye, eyeOff, lock, unlock, vol, volOff, grip, pointer, razor, hand, magnet, right, down, flag, play, pause, skipBack, skipFwd, left, rightArrow, repeat, locate, locateFixed, paste, filePlus, logOut, undo, redo, popout, crop, boxSelect, settings, arrowStart, arrowEnd, reset, maximize, sparkles, upload, bookOpen, keyboard }
export type IconName = keyof typeof icons

const props = defineProps<{ name: IconName; size?: number }>()
const svg = computed(() => icons[props.name])
const px = computed(() => `${props.size ?? 16}px`)
</script>

<template>
  <span class="icon" :style="{ width: px, height: px }" aria-hidden="true" v-html="svg" />
</template>

<style scoped>
.icon { display: inline-flex; flex: none; }
.icon :deep(svg) { width: 100%; height: 100%; }
</style>
