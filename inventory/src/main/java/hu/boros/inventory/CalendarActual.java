package hu.boros.inventory;

import jakarta.persistence.*;
import java.time.LocalDate;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.annotations.Subselect;
import org.hibernate.annotations.Synchronize;
import org.hibernate.type.SqlTypes;

@Entity
@Immutable
@Synchronize({"item", "calendar_inventory_fact"})
// The row key is internal. CalendarFacts computes stable public sale UUIDs in Java.
@Subselect(
    """
    SELECT CONCAT('SALE:', i.id) AS id, 'SALE' AS fact_type, i.id AS item_id,
       i.name AS item_name, f.event_id,
       CASE WHEN i.status = 'SOLD' THEN i.sold_date END AS actual_on,
       i.location_id AS origin_location_id, NULL AS destination_location_id,
       (i.status <> 'SOLD' OR i.sold_date IS NULL) AS withdrawn, i.version AS source_version
     FROM item i
     LEFT JOIN calendar_inventory_fact f ON f.item_id = i.id AND f.fact_type = 'SALE'
     WHERE (i.status = 'SOLD' AND i.sold_date IS NOT NULL) OR f.event_id IS NOT NULL
     UNION ALL
     SELECT CONCAT('MOVE:', f.id), f.fact_type, f.item_id, i.name, f.event_id, f.moved_on,
       f.origin_location_id, f.destination_location_id, FALSE, 0
     FROM calendar_inventory_fact f JOIN item i ON i.id = f.item_id
     WHERE f.fact_type = 'MOVE'
    """)
class CalendarActual {
  @Id
  @Column(length = 41)
  String id;

  @Enumerated(EnumType.STRING)
  @JdbcTypeCode(SqlTypes.VARCHAR)
  CalendarEvent.Type factType;

  String itemId;
  String itemName;
  String eventId;
  LocalDate actualOn;
  String originLocationId;
  String destinationLocationId;
  long withdrawn;
  long sourceVersion;

  protected CalendarActual() {}
}
