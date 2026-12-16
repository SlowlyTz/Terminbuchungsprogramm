-- =====================================================================
-- 030_app.sql – Ergänzungen für Anmeldung, Buchungen und Verwaltung
--
-- Nach 010 (und ggf. den Seeds 02x) mit einem Datenbank-Admin ausführen.
-- Wiederholbar: ergänzt nur Fehlendes, vorhandene Daten bleiben erhalten.
-- Schlägt der letzte Schritt fehl, gibt es Buchungen mit Ende <= Beginn;
-- diese korrigieren und das Skript erneut ausführen.
-- =====================================================================

SET NAMES utf8mb4;
USE raumbuchung;

-- Protokoll; user_name bleibt als Momentaufnahme auch ohne Benutzer lesbar
CREATE TABLE IF NOT EXISTS audit_log (
  audit_log_id  INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  created_at    DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,  -- UTC
  user_id       INT UNSIGNED   NULL,      -- NULL = Benutzer wurde gelöscht
  user_name     VARCHAR(201)   NOT NULL,
  action        VARCHAR(40)    NOT NULL,
  details       VARCHAR(1000)  NOT NULL DEFAULT '',
  CONSTRAINT pk_audit_log PRIMARY KEY (audit_log_id),
  INDEX ix_audit_log_created (created_at),
  CONSTRAINT fk_audit_log_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_login_at DATETIME NULL AFTER locked_until;

-- Termin findet zusätzlich als Videokonferenz statt
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS is_online BOOLEAN NOT NULL DEFAULT 0 AFTER note,
  ADD INDEX IF NOT EXISTS ix_bookings_room_time (room_id, is_active, starts_at, ends_at);

-- Person ist online zugeschaltet und belegt keinen Platz im Raum
ALTER TABLE booking_participants
  ADD COLUMN IF NOT EXISTS is_online BOOLEAN NOT NULL DEFAULT 0 AFTER status,
  ADD INDEX IF NOT EXISTS ix_booking_participants_user (user_id, is_active);

ALTER TABLE bookings
  ADD CONSTRAINT IF NOT EXISTS ck_bookings_time CHECK (ends_at > starts_at);
