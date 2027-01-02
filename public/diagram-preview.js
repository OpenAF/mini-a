// Shared diagram previews and exports for Simple, Advanced, and the MCP tester.
    function openMermaidFullscreen(svg, originalViewBoxAttr, originalPreserveAspectRatio, svgText, imageKind) {
        const dialog = document.createElement('dialog');
        dialog.className = 'mermaid-fullscreen';
        const kind = imageKind || (typeof svgText === 'string' ? 'SVG' : 'Mermaid');
        dialog.setAttribute('aria-label', 'Full-screen ' + kind + ' diagram. Pinch to zoom and drag to pan.');
        const stage = document.createElement('div');
        stage.className = 'mermaid-fullscreen-stage';
        const picture = document.createElement('img');
        picture.alt = kind + ' diagram';
        picture.draggable = false;
        // An image keeps SVG IDs isolated from the inline diagram and preserves its view.
        const copy = svg.cloneNode(true);
        if (originalViewBoxAttr) copy.setAttribute('viewBox', originalViewBoxAttr);
        else copy.removeAttribute('viewBox');
        if (originalPreserveAspectRatio) copy.setAttribute('preserveAspectRatio', originalPreserveAspectRatio);
        else copy.removeAttribute('preserveAspectRatio');
        copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
        picture.src = url;
        stage.appendChild(picture);
        const controls = createMermaidActionMenu(true, kind);
        dialog.append(stage, controls);
        const exportStatus = addMermaidExportStatus(dialog);
        const previousFocus = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        document.body.appendChild(dialog);
        document.body.style.overflow = 'hidden';
        let scale = 1;
        let x = 0;
        let y = 0;
        const pointers = new Map();
        function apply() {
            picture.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
        }

        // Measure the fitted image inside its full-screen box, including zoom.
        function displayedWidth() {
            const rect = picture.getBoundingClientRect()
            if (!picture.naturalWidth || !picture.naturalHeight) return 0
            return Math.min(rect.width, rect.height * picture.naturalWidth / picture.naturalHeight)
        }

        function zoom(factor, anchorX = 0, anchorY = 0) {
            const nextScale = Math.max(0.35, Math.min(12, scale * factor));
            const ratio = nextScale / scale;
            x = anchorX - (anchorX - x) * ratio;
            y = anchorY - (anchorY - y) * ratio;
            scale = nextScale;
        }
        function gesture() {
            const points = Array.from(pointers.values());
            const a = points[0];
            const b = points[1] || a;
            return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
                distance: Math.hypot(a.x - b.x, a.y - b.y) };
        }
        stage.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            stage.setPointerCapture(event.pointerId);
        });
        stage.addEventListener('pointermove', event => {
            if (!pointers.has(event.pointerId)) return;
            const before = gesture();
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            const after = gesture();
            const rect = stage.getBoundingClientRect();
            if (before.distance > 0 && after.distance > 0) {
                zoom(after.distance / before.distance,
                    before.x - rect.left - rect.width / 2,
                    before.y - rect.top - rect.height / 2);
            }
            x += after.x - before.x;
            y += after.y - before.y;
            apply();
        });
        function release(event) { pointers.delete(event.pointerId); }
        stage.addEventListener('pointerup', release);
        stage.addEventListener('pointercancel', release);
        stage.addEventListener('lostpointercapture', release);
        stage.addEventListener('wheel', event => {
            event.preventDefault();
            const rect = stage.getBoundingClientRect();
            zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12,
                event.clientX - rect.left - rect.width / 2,
                event.clientY - rect.top - rect.height / 2);
            apply();
        }, { passive: false });
        controls.addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            const action = button.getAttribute('data-action');
            if (action.startsWith('download-') || action.startsWith('copy-')) {
                if (typeof svgText === 'string') exportSvgDiagram(svgText, action, button, exportStatus, kind === 'Mermaid' ? 'mermaid' : 'diagram', scale, displayedWidth());
                else exportMermaidDiagram(svg, originalViewBoxAttr, originalPreserveAspectRatio, action, button, exportStatus, scale, displayedWidth());
                return;
            }
            if (action === 'close') { dialog.close(); return; }
            if (action === 'reset') { scale = 1; x = 0; y = 0; }
            if (action === 'zoom-in') zoom(1.2);
            if (action === 'zoom-out') zoom(1 / 1.2);
            apply();
        });
        dialog.addEventListener('close', () => {
            pointers.clear();
            URL.revokeObjectURL(url);
            dialog.remove();
            document.body.style.overflow = previousOverflow;
            if (previousFocus && previousFocus.isConnected) previousFocus.focus();
        }, { once: true });
        dialog.showModal();
        controls.querySelector('[data-action="close"]').focus();
    }

    function addMermaidExportStatus(container) {
        const status = document.createElement('span');
        status.className = 'mermaid-export-status';
        status.setAttribute('role', 'status');
        container.appendChild(status);
        return status;
    }

    // Restore the original viewport and inherited styles before exporting Mermaid.
    function exportMermaidDiagram(svg, originalViewBox, originalAspectRatio, action, button, status, zoom = 1, displayWidth = 0) {
        return exportSvgDiagram(function() {
            const copy = svg.cloneNode(true);
            if (originalViewBox) copy.setAttribute('viewBox', originalViewBox);
            else copy.removeAttribute('viewBox');
            if (originalAspectRatio) copy.setAttribute('preserveAspectRatio', originalAspectRatio);
            else copy.removeAttribute('preserveAspectRatio');
            copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
            const bounds = (originalViewBox || '').trim().split(/[\s,]+/).map(Number);
            const rect = svg.getBoundingClientRect();
            const width = bounds.length === 4 && bounds[2] > 0 ? bounds[2] : rect.width;
            const height = bounds.length === 4 && bounds[3] > 0 ? bounds[3] : rect.height;
            copy.setAttribute('width', width); copy.setAttribute('height', height);
            copy.style.maxWidth = 'none'; copy.style.width = width + 'px'; copy.style.height = height + 'px';
            // Mermaid embeds its theme styles; preserve inherited label fonts as well.
            const style = getComputedStyle(svg);
            copy.style.fontFamily = style.fontFamily; copy.style.fontSize = style.fontSize;
            copy.style.color = style.color;
            return new XMLSerializer().serializeToString(copy)
        }, action, button, status, 'mermaid', zoom, displayWidth)
    }

    // Offer the same image actions in inline and full-screen previews.
    var diagramExportActions = [
        ['download-svg', 'Download SVG'],
        ['download-png', 'Download PNG (2×)'],
        ['download-png-4x', 'Download PNG (4×)'],
        ['copy-svg', 'Copy SVG source'],
        ['copy-png', 'Copy PNG (2×)']
    ]

    function createMermaidActionMenu(fullscreen, kind = 'Mermaid') {
        const menu = document.createElement(fullscreen ? 'div' : 'details');
        menu.className = 'mermaid-diagram-controls';
        if (fullscreen) {
            menu.setAttribute('role', 'toolbar');
            menu.setAttribute('aria-label', kind + ' controls');
        }
        const actions = [
            ['zoom-out', 'Zoom out'], ['zoom-in', 'Zoom in'], ['reset', 'Reset view'],
            ...diagramExportActions,
            fullscreen ? ['close', 'Close full screen'] : ['fullscreen', 'Open full screen']
        ];
        menu.innerHTML = (fullscreen ? '' : '<summary aria-label="Mermaid actions" title="Mermaid actions">⋯</summary>') +
            '<div class="mermaid-control-group">' +
            actions.map(([action, label]) => '<button type="button" class="mermaid-control-btn" data-action="' +
                action + '" aria-label="' + label + '" title="' + label + '">' +
                diagramActionIcon(action) + '<span class="diagram-action-label">' + label + '</span></button>').join('') + '</div>';
        if (!fullscreen) bindDiagramMenu(menu);
        return menu;
    }

    function addSvgDownloadControl(container, source, kind = 'SVG') {
        let scale = 1
        // Live previews resolve the current SVG when an action is selected.
        var getSvgText = typeof source === 'function' ? source : () => source
        const filename = kind === 'Mermaid' ? 'mermaid' : 'diagram';
        if (container.querySelector('.svg-download-button')) return;
        const controls = document.createElement('div');
        controls.className = 'svg-controls';
        controls.setAttribute('role', 'group');
        controls.setAttribute('aria-label', kind + ' controls');
        const image = container.querySelector('img');
        if (image) {
            let baseWidth = 0
            var initialMaxWidth = image.style.maxWidth || ''
            const resizeButton = (label, icon, action) => {
                const button = document.createElement('button');
                button.type = 'button'; button.className = 'svg-resize-button';
                button.title = label; button.setAttribute('aria-label', label);
                button.innerHTML = diagramActionIcon(icon) + '<span>' + label + '</span>';
                button.addEventListener('click', action); controls.appendChild(button);
                return button;
            };
            const resize = next => {
                if (!baseWidth) baseWidth = image.getBoundingClientRect().width;
                if (!baseWidth) return;
                scale = Math.max(.25, Math.min(3, next));
                image.style.width = (baseWidth * scale) + 'px';
                image.style.maxWidth = 'none';
                smaller.disabled = scale <= .25;
                larger.disabled = scale >= 3;
            };
            const smaller = resizeButton(kind === 'SVG' ? 'Shrink SVG' : 'Zoom out', 'zoom-out', () => resize(scale - .25));
            const larger = resizeButton(kind === 'SVG' ? 'Enlarge SVG' : 'Zoom in', 'zoom-in', () => resize(scale + .25));
            resizeButton(kind === 'SVG' ? 'Reset SVG size' : 'Reset view', 'reset', () => {
                scale = 1; baseWidth = 0;
                image.style.width = ''
                image.style.maxWidth = initialMaxWidth
                smaller.disabled = false; larger.disabled = false;
            });
        }
        var status = document.createElement('span')
        status.className = 'svg-export-status'
        status.setAttribute('role', 'status')

        // Resolve the current preview and dimensions when each action is triggered.
        diagramExportActions.forEach(function([action, label]) {
            var button = document.createElement('button')
            button.type = 'button'
            if (action === 'download-svg') button.className = 'svg-download-button'
            if (action.startsWith('download-png')) button.className = 'svg-png-button'
            button.title = label
            button.dataset.action = action
            button.setAttribute('aria-label', label)
            button.innerHTML = diagramActionIcon(action) + '<span>' + label + '</span>'
            button.addEventListener('click', () => exportSvgDiagram(getSvgText, action, button, status, filename, scale, image?.getBoundingClientRect().width))
            controls.appendChild(button)
        })

        const fullscreen = document.createElement('button');
        fullscreen.type = 'button'; fullscreen.title = 'Open full screen';
        fullscreen.setAttribute('aria-label', 'Open full screen');
        fullscreen.innerHTML = diagramActionIcon('fullscreen') + '<span>Open full screen</span>';
        fullscreen.addEventListener('click', () => {
            // Restore focus to the visible menu trigger when the dialog closes.
            menu.open = false
            trigger.focus()
            var svgText = getSvgText()
            var svg = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement
            openMermaidFullscreen(svg, svg.getAttribute('viewBox'), svg.getAttribute('preserveAspectRatio'), svgText, kind)
        });
        controls.appendChild(fullscreen);
        const menu = document.createElement('details');
        menu.className = 'svg-actions';
        const trigger = document.createElement('summary');
        trigger.textContent = '⋯'; trigger.title = kind + ' actions';
        trigger.setAttribute('aria-label', kind + ' actions');
        menu.appendChild(trigger); menu.appendChild(controls);
        bindDiagramMenu(menu);
        controls.addEventListener('click', event => {
            if (event.target.closest('button') && event.target.closest('button') !== fullscreen) { menu.open = false; trigger.focus(); }
        });
        container.appendChild(menu);
        container.appendChild(status);
    }

    function bindDiagramMenu(menu) {
        // Safari can focus a containing pane (or report no target) before an action's click.
        // Outside pointer presses already dismiss the menu, so leave that click intact.
        menu.addEventListener('focusout', function(event) {
            var next = event.relatedTarget
            if (next && !menu.contains(next) && !next.contains?.(menu)) menu.open = false
        })
        menu.addEventListener('keydown', event => {
            if (event.key === 'Escape' && menu.open) {
                event.preventDefault(); event.stopPropagation();
                menu.open = false; menu.querySelector('summary').focus();
            }
        });
        if (!bindDiagramMenu.outsideListener) {
            document.addEventListener('pointerdown', event => {
                document.querySelectorAll('details.svg-actions[open], details.mermaid-diagram-controls[open]').forEach(openMenu => {
                    if (!openMenu.contains(event.target)) openMenu.open = false;
                });
            }, true);
            bindDiagramMenu.outsideListener = true;
        }
    }

    function renderMermaidPreview(container, svgText) {
        var doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
        var svg = doc.documentElement
        if (doc.querySelector('parsererror') || svg.localName !== 'svg' || svg.namespaceURI !== 'http://www.w3.org/2000/svg') {
            throw new Error('Invalid Mermaid SVG')
        }

        // Give the isolated image the diagram's natural dimensions.
        var bounds = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number)
        if (bounds.length === 4 && bounds.every(Number.isFinite) && bounds[2] > 0 && bounds[3] > 0) {
            svg.setAttribute('width', bounds[2])
            svg.setAttribute('height', bounds[3])
            svg.style.width = bounds[2] + 'px'
            svg.style.height = bounds[3] + 'px'
            svg.style.maxWidth = 'none'
        }

        // Keep the image and controls mounted through live updates to preserve zoom and focus.
        var imagePrefix = 'data:image/svg+xml;charset=utf-8,'
        var image = container.querySelector('.svg-image-stage img')
        if (!image) {
            container.className = 'svg-rendered-block mermaid-image-preview'
            var viewport = document.createElement('div')
            viewport.className = 'svg-viewport'
            var stage = document.createElement('div')
            stage.className = 'svg-image-stage'
            image = document.createElement('img')
            image.alt = 'Rendered Mermaid diagram'
            image.style.display = 'block'
            image.style.height = 'auto'
            stage.appendChild(image)
            viewport.appendChild(stage)
            container.replaceChildren(viewport)
            addSvgDownloadControl(container, () => decodeURIComponent(image.src.slice(imagePrefix.length)), 'Mermaid')
        }

        // SVG image documents isolate IDs and styles and disable scripts and external resources.
        image.src = imagePrefix + encodeURIComponent(new XMLSerializer().serializeToString(svg))
    }

    function diagramActionIcon(action) {
        const paths = {
            'zoom-out': 'M5 12h14',
            'zoom-in': 'M5 12h14M12 5v14',
            reset: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
            fullscreen: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
            close: 'm6 6 12 12M6 18 18 6',
            'download-svg': 'm8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
            'download-png': 'M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M15 7h.01',
            'copy-svg': 'M8 3H4v13m12-9h4v14H8V7h4m1 4-2 3 2 3m2-6 2 3-2 3',
            'copy-png': 'M8 3H4v13m12-9h4v14H8V7h4m-4 12 4-4 3 2 2-3 3 3m-5-7h.01'
        };
        return '<svg class="diagram-action-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + paths[action === 'download-png-4x' ? 'download-png' : action] + '"/></svg>';
    }

    // Route all diagram exports through the original SVG or its transparent PNG rendering.
    async function exportSvgDiagram(source, action, button, status, filename = 'diagram', scale = 1, displayWidth = 0) {
        if (button.disabled) return
        button.disabled = true
        status.textContent = ''
        try {
            var svgText = typeof source === 'function' ? source() : source
            if (action === 'copy-svg') {
                await copyToClipboard(svgText)
                status.textContent = 'SVG source copied to the clipboard.'
            } else if (action === 'copy-png') {
                await copyPngToClipboard(() => rasterizeDiagramPng(svgText, scale, displayWidth), filename + '.png', status)
            } else if (action.startsWith('download-png')) {
                await downloadSvgAsPng(svgText, filename + '.png', scale, displayWidth, action === 'download-png-4x' ? 4 : 2)
            } else {
                downloadVectorDiagram(svgText, filename)
            }
        } catch (_) {
            status.textContent = action === 'copy-svg'
                ? 'Could not copy the SVG source. Try again or download the SVG.'
                : 'Diagram export failed. Try again or download the SVG.'
        } finally {
            button.disabled = false
        }
    }

    // Keep clipboard access in the click and reuse the PNG for the browser's native copy menu if blocked.
    async function copyPngToClipboard(createPng, filename, status) {
        var png = Promise.resolve().then(createPng)
        if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
            try {
                await Promise.all([png, navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])])
                status.textContent = 'PNG copied to the clipboard.'
                return
            } catch (_) {
                // Safari can deny an otherwise valid write. The PNG can still be opened below.
            }
        }

        var blob = await png
        if (status.isConnected !== false) openImageCopyPreview(blob, filename)
    }

    // Show an actual image so touch users can invoke Safari's image callout.
    function openImageCopyPreview(blob, filename) {
        var dialog = document.createElement('dialog')
        dialog.className = 'image-copy-preview'
        dialog.setAttribute('aria-label', 'Copy PNG')
        var note = document.createElement('p')
        note.textContent = 'Touch and hold or right-click the image, then choose Copy.'
        var image = document.createElement('img')
        image.alt = 'PNG ready to copy'
        var controls = document.createElement('div')
        var download = document.createElement('a')
        download.textContent = 'Download PNG'
        download.download = filename
        var close = document.createElement('button')
        close.type = 'button'
        close.textContent = 'Close'
        close.addEventListener('click', () => dialog.close())
        controls.append(download, close)
        dialog.append(note, image, controls)

        var previousFocus = document.activeElement
        var url = URL.createObjectURL(blob)
        image.src = url
        download.href = url
        dialog.addEventListener('close', function() {
            URL.revokeObjectURL(url)
            dialog.remove()
            if (previousFocus?.isConnected) previousFocus.focus()
        }, { once: true })
        document.body.appendChild(dialog)
        dialog.showModal()
        close.focus()
    }

    // Bound raster dimensions while retaining the diagram's aspect ratio.
    function diagramPngSize(width, height, targetWidth) {
        var scale = Math.min(targetWidth / width, 8192 / width, 8192 / height, Math.sqrt(16777216 / width / height))
        return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
    }

    // Load SVG as an image so Mermaid's HTML labels can render on the canvas.
    async function loadDiagramImage(svgText) {
        var image = new Image()
        await new Promise((resolve, reject) => {
            image.onload = resolve
            image.onerror = () => reject(new Error('Unable to load SVG'))
            image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText)
        })
        return image
    }

    // Preserve the source viewport and vector content in the SVG download.
    function downloadVectorDiagram(svgText, filename) {
        downloadDiagramBlob(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }), filename + '.svg')
    }

    function downloadDiagramBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = filename;
        try {
            document.body.appendChild(link); link.click();
        } finally {
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
    }

    // Download the same PNG that the clipboard action uses.
    async function downloadSvgAsPng(svgText, filename, zoom = 1, displayWidth = 0, density = 2) {
        downloadDiagramBlob(await rasterizeDiagramPng(svgText, zoom, displayWidth, density), filename)
    }

    // Rasterize the full diagram at the requested display density.
    async function rasterizeDiagramPng(svgText, zoom, displayWidth, density = 2) {
        var source = await loadDiagramImage(svgText)
        var width = source.naturalWidth
        var height = source.naturalHeight
        if (!width || !height) throw new Error('SVG has no dimensions')
        var size = diagramPngSize(width, height, (displayWidth || width * zoom) * density)
        var svg = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement
        if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height)
        svg.setAttribute('width', size.width)
        svg.setAttribute('height', size.height)
        svg.style.setProperty('width', size.width + 'px', 'important')
        svg.style.setProperty('height', size.height + 'px', 'important')
        svg.style.setProperty('max-width', 'none', 'important')
        svg.style.setProperty('max-height', 'none', 'important')
        var raster = await loadDiagramImage(new XMLSerializer().serializeToString(svg))
        var canvas = document.createElement('canvas')
        canvas.width = size.width
        canvas.height = size.height
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(raster, 0, 0)
        return canvasPngBlob(canvas)
    }

    // Encode the current canvas while retaining its transparency.
    function canvasPngBlob(canvas) {
        return new Promise(function(resolve, reject) {
            canvas.toBlob(function(blob) {
                if (blob) resolve(blob)
                else reject(new Error('PNG encoding failed'))
            }, 'image/png')
        })
    }

