// SPDX-License-Identifier: AGPL-3.0-only
// Lucide icons bundled locally (lucide-static@0.460.0) so the app works offline.
// Add an import here when a new icon is used.
// Filled shapes are not in Lucide; drawn locally on the same 24px grid.
import circleFilled from "./glyphs/circle-filled.svg?url";
import squareFilled from "./glyphs/square-filled.svg?url";
import crop from "lucide-static/icons/crop.svg?url";
import refreshCw from "lucide-static/icons/refresh-cw.svg?url";
import rotateCw from "lucide-static/icons/rotate-cw.svg?url";
import eraserIcon from "lucide-static/icons/eraser.svg?url";
import gripVerticalIcon from "lucide-static/icons/grip-vertical.svg?url";
import highlighterIcon from "lucide-static/icons/highlighter.svg?url";
import messageSquareIcon from "lucide-static/icons/message-square.svg?url";
import minusIcon from "lucide-static/icons/minus.svg?url";
import penLineIcon from "lucide-static/icons/pen-line.svg?url";
import squareDashedIcon from "lucide-static/icons/square-dashed.svg?url";
import timer from "lucide-static/icons/timer.svg?url";
import circleAlert from "lucide-static/icons/circle-alert.svg?url";
import circle from "lucide-static/icons/circle.svg?url";
import clipboardCopy from "lucide-static/icons/clipboard-copy.svg?url";
import circleCheck from "lucide-static/icons/circle-check.svg?url";
import fileUp from "lucide-static/icons/file-up.svg?url";
import folderOpen from "lucide-static/icons/folder-open.svg?url";
import hash from "lucide-static/icons/hash.svg?url";
import mapPin from "lucide-static/icons/map-pin.svg?url";
import mousePointer2 from "lucide-static/icons/mouse-pointer-2.svg?url";
import moveUpRight from "lucide-static/icons/move-up-right.svg?url";
import redo2 from "lucide-static/icons/redo-2.svg?url";
import save from "lucide-static/icons/save.svg?url";
import scissors from "lucide-static/icons/scissors.svg?url";
import search from "lucide-static/icons/search.svg?url";
import share from "lucide-static/icons/share.svg?url";
import square from "lucide-static/icons/square.svg?url";
import type from "lucide-static/icons/type.svg?url";
import undo2 from "lucide-static/icons/undo-2.svg?url";
import x from "lucide-static/icons/x.svg?url";
import plusIcon from "lucide-static/icons/plus.svg?url";
import packageIcon from "lucide-static/icons/package.svg?url";
import folderIcon from "lucide-static/icons/folder.svg?url";
import chevronRightIcon from "lucide-static/icons/chevron-right.svg?url";
// RUN3 T38: the PDF tab and its page arrows.
import chevronLeftIcon from "lucide-static/icons/chevron-left.svg?url";
import fileTypeIcon from "lucide-static/icons/file-type.svg?url";
import fileIcon from "lucide-static/icons/file.svg?url";
import fileTextIcon from "lucide-static/icons/file-text.svg?url";
import imageIcon from "lucide-static/icons/image.svg?url";
import trash2Icon from "lucide-static/icons/trash-2.svg?url";
import cloudIcon from "lucide-static/icons/cloud.svg?url";
import cloudUploadIcon from "lucide-static/icons/cloud-upload.svg?url";
import paletteIcon from "lucide-static/icons/palette.svg?url";
import settingsIcon from "lucide-static/icons/settings.svg?url";
import minimize2Icon from "lucide-static/icons/minimize-2.svg?url";
import maximize2Icon from "lucide-static/icons/maximize-2.svg?url";
import menuIcon from "lucide-static/icons/menu.svg?url";
import serverIcon from "lucide-static/icons/server.svg?url";
import globeIcon from "lucide-static/icons/globe.svg?url";
import keyIcon from "lucide-static/icons/key.svg?url";
import copyIcon from "lucide-static/icons/copy.svg?url";

import mdHeadingIcon from "lucide-static/icons/heading.svg?url";
import mdListIcon from "lucide-static/icons/list.svg?url";
import mdListOrderedIcon from "lucide-static/icons/list-ordered.svg?url";
import mdTableIcon from "lucide-static/icons/table.svg?url";
import mdTagIcon from "lucide-static/icons/tag.svg?url";
import mdBoldIcon from "lucide-static/icons/bold.svg?url";
import mdLinkIcon from "lucide-static/icons/link.svg?url";
import mdEyeIcon from "lucide-static/icons/eye.svg?url";
import mdPencilIcon from "lucide-static/icons/pencil.svg?url";
import mdMaximizeIcon from "lucide-static/icons/maximize.svg?url";
import mdChevronUpIcon from "lucide-static/icons/chevron-up.svg?url";
import mdChevronDownIcon from "lucide-static/icons/chevron-down.svg?url";
import mdImagePlusIcon from "lucide-static/icons/image-plus.svg?url";
import fileDownIcon from "lucide-static/icons/file-down.svg?url";
// Jolt T1: the address bar's Back, Forward and Up, and the Open and Clipboard columns' collapse buttons and strips.
import arrowLeftIcon from "lucide-static/icons/arrow-left.svg?url";
import arrowRightIcon from "lucide-static/icons/arrow-right.svg?url";
import arrowUpIcon from "lucide-static/icons/arrow-up.svg?url";
import clipboardIcon from "lucide-static/icons/clipboard.svg?url";
import panelLeftIcon from "lucide-static/icons/panel-left.svg?url";
import panelRightIcon from "lucide-static/icons/panel-right.svg?url";
// Jolt T3: the explorer toolbar, sidebar pins and This PC / Other devices.
import t3_pin from "lucide-static/icons/pin.svg?url";
import t3_arrow_up_down from "lucide-static/icons/arrow-up-down.svg?url";
import t3_clipboard_paste from "lucide-static/icons/clipboard-paste.svg?url";
import t3_upload from "lucide-static/icons/upload.svg?url";
import t3_download from "lucide-static/icons/download.svg?url";
import t3_text_cursor_input from "lucide-static/icons/text-cursor-input.svg?url";
import t3_ellipsis from "lucide-static/icons/ellipsis.svg?url";
import t3_folder_plus from "lucide-static/icons/folder-plus.svg?url";
import t3_file_plus from "lucide-static/icons/file-plus.svg?url";
import t3_monitor from "lucide-static/icons/monitor.svg?url";
import t3_laptop from "lucide-static/icons/laptop.svg?url";
import t3_layout_grid from "lucide-static/icons/layout-grid.svg?url";
export const ICON_URLS: Record<string, string> = {
  "pin": t3_pin,
  "arrow-up-down": t3_arrow_up_down,
  "clipboard-paste": t3_clipboard_paste,
  "upload": t3_upload,
  "download": t3_download,
  "text-cursor-input": t3_text_cursor_input,
  "ellipsis": t3_ellipsis,
  "folder-plus": t3_folder_plus,
  "file-plus": t3_file_plus,
  "monitor": t3_monitor,
  "laptop": t3_laptop,
  "layout-grid": t3_layout_grid,

  "arrow-left": arrowLeftIcon,
  "arrow-right": arrowRightIcon,
  "arrow-up": arrowUpIcon,
  "clipboard": clipboardIcon,
  "panel-left": panelLeftIcon,
  "panel-right": panelRightIcon,
  "heading": mdHeadingIcon,
  "list": mdListIcon,
  "list-ordered": mdListOrderedIcon,
  "table": mdTableIcon,
  "tag": mdTagIcon,
  "bold": mdBoldIcon,
  "link": mdLinkIcon,
  "eye": mdEyeIcon,
  "pencil": mdPencilIcon,
  "maximize": mdMaximizeIcon,
  "chevron-up": mdChevronUpIcon,
  "chevron-down": mdChevronDownIcon,
  "image-plus": mdImagePlusIcon,
  "file-down": fileDownIcon,
  "circle": circle,
  "circle-alert": circleAlert,
  "x": x,
  "circle-check": circleCheck,
  "timer": timer,
  "crop": crop,
  "refresh-cw": refreshCw,
  "rotate-cw": rotateCw,
  "circle-filled": circleFilled,
  "square-filled": squareFilled,
  "clipboard-copy": clipboardCopy,
  "folder-open": folderOpen,
  "file-up": fileUp,
  "hash": hash,
  "map-pin": mapPin,
  "mouse-pointer-2": mousePointer2,
  "move-up-right": moveUpRight,
  "redo-2": redo2,
  "save": save,
  "scissors": scissors,
  "search": search,
  "share": share,
  "square": square,
  "type": type,
  "undo-2": undo2,
  "plus": plusIcon,
  "package": packageIcon,
  "folder": folderIcon,
  "chevron-right": chevronRightIcon,
  "chevron-left": chevronLeftIcon,
  "file-type": fileTypeIcon,
  "file": fileIcon,
  "file-text": fileTextIcon,
  "image": imageIcon,
  "trash-2": trash2Icon,
  "cloud": cloudIcon,
  "cloud-upload": cloudUploadIcon,
  "palette": paletteIcon,
  "settings": settingsIcon,
  "minimize-2": minimize2Icon,
  "maximize-2": maximize2Icon,
  "menu": menuIcon,
  "server": serverIcon,
  "globe": globeIcon,
  "key": keyIcon,
  "copy": copyIcon,
  "eraser": eraserIcon,
  "grip-vertical": gripVerticalIcon,
  "highlighter": highlighterIcon,
  "message-square": messageSquareIcon,
  "minus": minusIcon,
  "pen-line": penLineIcon,
  "square-dashed": squareDashedIcon,
};
