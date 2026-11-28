$(document).ready(function () {
    let cart = [];
    let html5QrCode = null;
    let ownerQrScanner = null; // NEW: Owner camera scanner instance
    let isScanning = false;
    let isOwnerScanning = false; // NEW: Owner scanner state
    let modalOpen = false;
    let pendingProduct = null;

    const today = new Date().toISOString().split('T')[0];
    $('#salesDate').val(today);

    $('#btnCashierView').on('click', function () {
        stopOwnerScanner(); // NEW: Stop owner camera if open
        $(this).addClass('active');
        $('#btnOwnerView').removeClass('active');
        $('#ownerSection').hide();
        $('#cashierSection').show();
    });

    $('#btnOwnerView').on('click', function () {
        $(this).addClass('active');
        $('#btnCashierView').removeClass('active');
        $('#cashierSection').hide();
        $('#ownerSection').show();
        loadOwnerSales($('#salesDate').val());
        loadCatalogItems(); // NEW: Load registered items list
    });

    $('#btnToggleCam').on('click', function () {
        if (!isScanning) {
            html5QrCode = new Html5Qrcode("reader");
            html5QrCode.start(
                { facingMode: "environment" },
                { fps: 10, qrbox: { width: 220, height: 220 } },
                function (decodedText) {
                    if (modalOpen) return;
                    if (navigator.vibrate) navigator.vibrate(100);
                    lookupQrItem(decodedText);
                }
            ).then(() => {
                isScanning = true;
                $('#btnToggleCam').text('Stop QR Scanner');
            }).catch(err => alert("Camera error (HTTPS required): " + err));
        } else {
            html5QrCode.stop().then(() => {
                isScanning = false;
                $('#btnToggleCam').text('Start QR Scanner');
            });
        }
    });

    // NEW: Owner Scan QR button handler
    $('#btnOwnerScanQr').on('click', function () {
        if (!isOwnerScanning) {
            $('#ownerQrReader').show();
            ownerQrScanner = new Html5Qrcode("ownerQrReader");
            ownerQrScanner.start(
                { facingMode: "environment" },
                { fps: 10, qrbox: { width: 200, height: 200 } },
                function (decodedText) {
                    if (navigator.vibrate) navigator.vibrate(100);
                    $('#newItemQr').val(decodedText.trim());
                    stopOwnerScanner();
                }
            ).then(() => {
                isOwnerScanning = true;
                $('#btnOwnerScanQr').text('Stop');
            }).catch(err => {
                $('#ownerQrReader').hide();
                alert("Camera error: " + err);
            });
        } else {
            stopOwnerScanner();
        }
    });

    // NEW: Helper to stop owner scanner cleanly
    function stopOwnerScanner() {
        if (ownerQrScanner && isOwnerScanning) {
            ownerQrScanner.stop().then(() => {
                isOwnerScanning = false;
                $('#ownerQrReader').hide();
                $('#btnOwnerScanQr').text('Scan QR');
            });
        }
    }

    $('#btnManualAdd').on('click', function () {
        const code = $('#qrInput').val().trim();
        if (code) {
            lookupQrItem(code);
            $('#qrInput').val('');
        }
    });

    function lookupQrItem(qrCode) {
        modalOpen = true;
        $.get(`/api/items/${encodeURIComponent(qrCode)}`)
            .done(function (product) {
                pendingProduct = product;
                $('#modalItemName').text(product.name);
                $('#modalItemPrice').text(`${parseFloat(product.price).toFixed(2)} / ${product.unit}`);
                $('#modalUnitLabel').text(product.unit);
                $('#modalQtyInput').val(1);
                $('#qtyModal').fadeIn(150);
                $('#modalQtyInput').focus().select();
            })
            .fail(function () {
                alert("QR Code not recognized: " + qrCode);
                modalOpen = false;
            });
    }

    $('.btn-qty-preset').on('click', function () {
        $('#modalQtyInput').val($(this).data('val'));
    });

    $('#btnCancelQty').on('click', function () {
        $('#qtyModal').fadeOut(150);
        pendingProduct = null;
        setTimeout(() => { modalOpen = false; }, 500);
    });

    $('#btnConfirmQty').on('click', function () {
        const qty = parseFloat($('#modalQtyInput').val());
        if (!pendingProduct || isNaN(qty) || qty <= 0) {
            return alert("Please enter a valid quantity.");
        }

        const price = parseFloat(pendingProduct.price);
        const existing = cart.find(item => item.item_id === pendingProduct.item_id);

        if (existing) {
            existing.qty = parseFloat((existing.qty + qty).toFixed(2));
            existing.subtotal = parseFloat((existing.qty * price).toFixed(2));
        } else {
            cart.push({
                item_id: pendingProduct.item_id,
                name: pendingProduct.name,
                unit: pendingProduct.unit,
                price: price,
                qty: qty,
                subtotal: parseFloat((qty * price).toFixed(2))
            });
        }

        renderCart();
        $('#qtyModal').fadeOut(150);
        pendingProduct = null;
        setTimeout(() => { modalOpen = false; }, 800);
    });

    function renderCart() {
        const $tbody = $('#cartBody').empty();
        let subtotal = 0;

        cart.forEach((item, index) => {
            subtotal += item.subtotal;
            $tbody.append(`
                <tr>
                    <td>${item.name}<br><small>${item.price.toFixed(2)} / ${item.unit}</small></td>
                    <td>${item.qty} ${item.unit}</td>
                    <td>${item.subtotal.toFixed(2)}</td>
                    <td><button class="btn-remove" data-idx="${index}">X</button></td>
                </tr>
            `);
        });

        const tax = subtotal * 0.12;
        const grandTotal = subtotal + tax;

        $('#lblSubtotal').text(subtotal.toFixed(2));
        $('#lblTax').text(tax.toFixed(2));
        $('#lblTotal').text(grandTotal.toFixed(2));
    }

    $(document).on('click', '.btn-remove', function () {
        const idx = $(this).data('idx');
        cart.splice(idx, 1);
        renderCart();
    });

    $('#btnCheckout').on('click', function () {
        if (cart.length === 0) return alert("Cart is empty!");

        const total = parseFloat($('#lblTotal').text());
        $.ajax({
            url: '/api/checkout',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ total: total, items: cart }),
            success: function (res) {
                alert("Sale recorded! Order #" + res.orderId);
                cart = [];
                renderCart();
            },
            error: function () {
                alert("Failed to save order.");
            }
        });
    });

    $('#btnCreateItem').on('click', function () {
        const qrCode = $('#newItemQr').val().trim(); // NEW: Read custom QR code
        const name = $('#newItemName').val().trim();
        const price = parseFloat($('#newItemPrice').val());
        const unit = $('#newItemUnit').val();

        if (!name || isNaN(price) || price <= 0) {
            return alert("Enter a valid item name and price.");
        }

        $.ajax({
            url: '/api/items',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ qrCode: qrCode, name: name, price: price, unit: unit }), // NEW: Include qrCode
            success: function (res) {
                $('#qrcodeCanvas').empty();
                new QRCode(document.getElementById("qrcodeCanvas"), {
                    text: res.qrCode,
                    width: 160,
                    height: 160
                });
                $('#generatedQrLabel').text(`${res.qrCode} — ${res.name} (${res.price}/${res.unit})`);
                $('#generatedQrBox').show();
                $('#newItemQr').val(''); // NEW: Clear QR input
                $('#newItemName').val('');
                $('#newItemPrice').val('');
                loadCatalogItems(); // NEW: Refresh catalog table
            },
            error: function () {
                alert("Error creating item (check if QR code already exists).");
            }
        });
    });

    // NEW: Load all registered items into Owner catalog table
    function loadCatalogItems() {
        $.get('/api/items', function (items) {
            const $tbody = $('#catalogItemsBody').empty();
            if (!items || items.length === 0) {
                $tbody.append('<tr><td colspan="3">No items registered yet.</td></tr>');
                return;
            }
            items.forEach(item => {
                $tbody.append(`
                    <tr>
                        <td><strong>${item.qr_code || ('HW-' + item.item_id)}</strong></td>
                        <td>${item.name}</td>
                        <td>${parseFloat(item.price).toFixed(2)} / ${item.unit}</td>
                    </tr>
                `);
            });
        });
    }

    $('#btnLoadSales').on('click', function () {
        loadOwnerSales($('#salesDate').val());
    });

    function loadOwnerSales(dateStr) {
        $.get(`/api/owner/sales?date=${dateStr}`, function (data) {
            $('#kpiRevenue').text(parseFloat(data.summary.totalRevenue).toFixed(2));
            $('#kpiOrders').text(data.summary.totalOrders);

            const $tbody = $('#ownerItemsBody').empty();
            if (data.items.length === 0) {
                $tbody.append('<tr><td colspan="3">No sales recorded for this day.</td></tr>');
                return;
            }

            data.items.forEach(item => {
                $tbody.append(`
                    <tr>
                        <td>${item.name}</td>
                        <td><strong>${item.totalQty} ${item.unit}</strong></td>
                        <td>${parseFloat(item.itemRevenue).toFixed(2)}</td>
                    </tr>
                `);
            });
        });
    }
});
