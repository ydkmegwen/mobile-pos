package com.example.pos;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.web.bind.annotation.*;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.*;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
public class PosController {

    @Autowired
    private JdbcTemplate jdbc;

    // 1. Lookup item by custom QR code OR fallback HW-ID / numeric ID
    @GetMapping("/items/{qrCode}")
    public Map<String, Object> getItemByQr(@PathVariable String qrCode) {
        String raw = qrCode.trim();

        // NEW: Check custom qr_code column first
        List> rows = jdbc.queryForList(
            "SELECT item_id, qr_code, name, price, unit FROM products WHERE UPPER(qr_code) = UPPER(?)", raw
        );

        // ORIGINAL: Fallback to HW-ID or numeric item_id
        if (rows.isEmpty()) {
            String cleanId = raw.toUpperCase().replace("HW-", "").trim();
            if (cleanId.matches("\\d+")) {
                rows = jdbc.queryForList(
                    "SELECT item_id, qr_code, name, price, unit FROM products WHERE item_id = ?",
                    Integer.parseInt(cleanId)
                );
            }
        }

        if (rows.isEmpty()) {
            throw new RuntimeException("Item not found");
        }
        return rows.get(0);
    }

    // 2. Owner: Add a new hardware item and assign custom QR or auto-generate HW-ID
    @PostMapping("/items")
    public Map<String, Object> createItem(@RequestBody Map<String, Object> payload) {
        String name = payload.get("name").toString().trim();
        double price = Double.parseDouble(payload.get("price").toString());
        String unit = payload.get("unit").toString().trim();
        // NEW: Read optional custom QR code
        String customQr = payload.get("qrCode") != null ? payload.get("qrCode").toString().trim() : "";

        KeyHolder keyHolder = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement(
                "INSERT INTO products (name, price, unit, qr_code) VALUES (?, ?, ?, ?)",
                Statement.RETURN_GENERATED_KEYS
            );
            ps.setString(1, name);
            ps.setDouble(2, price);
            ps.setString(3, unit);
            ps.setString(4, customQr.isEmpty() ? null : customQr);
            return ps;
        }, keyHolder);

        int newId = keyHolder.getKey().intValue();
        // NEW: Use custom QR if provided, otherwise default to HW-<id>
        String finalQr = customQr.isEmpty() ? "HW-" + newId : customQr;
        if (customQr.isEmpty()) {
            jdbc.update("UPDATE products SET qr_code = ? WHERE item_id = ?", finalQr, newId);
        }

        return Map.of(
            "item_id", newId,
            "qrCode", finalQr,
            "name", name,
            "price", price,
            "unit", unit
        );
    }

    // 3. List all items
    @GetMapping("/items")
    public List> getAllItems() {
        return jdbc.queryForList("SELECT item_id, qr_code, name, price, unit FROM products ORDER BY item_id DESC");
    }

    // 4. Save completed checkout with decimal quantities
    @PostMapping("/checkout")
    public Map<String, Object> checkout(@RequestBody Map<String, Object> payload) {
        double total = Double.parseDouble(payload.get("total").toString());
        List> items = (List>) payload.get("items");

        KeyHolder keyHolder = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement(
                "INSERT INTO orders (sale_date, total_amount) VALUES (CURDATE(), ?)",
                Statement.RETURN_GENERATED_KEYS
            );
            ps.setDouble(1, total);
            return ps;
        }, keyHolder);

        int orderId = keyHolder.getKey().intValue();

        for (Map<String, Object> item : items) {
            jdbc.update(
                "INSERT INTO order_items (order_id, item_id, product_name, unit, quantity, subtotal) VALUES (?, ?, ?, ?, ?, ?)",
                orderId,
                item.get("item_id"),
                item.get("name"),
                item.get("unit"),
                item.get("qty"),
                item.get("subtotal")
            );
        }

        return Map.of("status", "success", "orderId", orderId);
    }

    // 5. Owner Analytics: Daily sales & item quantity breakdown
    @GetMapping("/owner/sales")
    public Map<String, Object> getDailySales(@RequestParam String date) {
        Map<String, Object> summary = jdbc.queryForMap(
            "SELECT COALESCE(SUM(total_amount), 0) AS totalRevenue, COUNT(*) AS totalOrders " +
            "FROM orders WHERE sale_date = ?", date
        );

        List> itemBreakdown = jdbc.queryForList(
            "SELECT oi.product_name AS name, oi.unit AS unit, SUM(oi.quantity) AS totalQty, SUM(oi.subtotal) AS itemRevenue " +
            "FROM order_items oi JOIN orders o ON oi.order_id = o.order_id " +
            "WHERE o.sale_date = ? GROUP BY oi.item_id, oi.product_name, oi.unit ORDER BY totalQty DESC", date
        );

        Map<String, Object> response = new HashMap<>();
        response.put("summary", summary);
        response.put("items", itemBreakdown);
        return response;
    }
}
