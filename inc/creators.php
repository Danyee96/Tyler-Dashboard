<?php
declare(strict_types=1);

function creator_schema(bool $sqlite): array
{
    $id = $sqlite ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT AUTO_INCREMENT PRIMARY KEY';
    $tail = $sqlite ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    return [
        "CREATE TABLE IF NOT EXISTS creators (
            id $id, name VARCHAR(120) NOT NULL, platform VARCHAR(120) NOT NULL,
            photo VARCHAR(1000) NOT NULL DEFAULT '', status VARCHAR(12) NOT NULL DEFAULT 'Active'
        )$tail",
        "CREATE TABLE IF NOT EXISTS creator_prospects (
            id $id, name VARCHAR(120) NOT NULL, stage VARCHAR(24) NOT NULL,
            channel_key CHAR(64) NULL UNIQUE, details TEXT NOT NULL, revision INT NOT NULL DEFAULT 1,
            creator_id INT NULL, FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE SET NULL
        )$tail",
        "CREATE TABLE IF NOT EXISTS creator_tasks (
            id $id, creator_id INT NOT NULL, title VARCHAR(240) NOT NULL, done INT NOT NULL DEFAULT 0,
            FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE CASCADE
        )$tail",
        "CREATE TABLE IF NOT EXISTS creator_task_dates (
            task_id INT PRIMARY KEY, start_date DATE NOT NULL, end_date DATE NULL,
            FOREIGN KEY (task_id) REFERENCES creator_tasks(id) ON DELETE CASCADE
        )$tail",
        "CREATE TABLE IF NOT EXISTS creator_notes (
            creator_id INT PRIMARY KEY, note TEXT NOT NULL,
            FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE CASCADE
        )$tail",
        "CREATE TABLE IF NOT EXISTS creator_promotions (
            id $id, creator_id INT NOT NULL, post_date DATE NOT NULL, type VARCHAR(60) NOT NULL,
            link VARCHAR(1000) NOT NULL DEFAULT '', views BIGINT NOT NULL DEFAULT 0,
            stamp VARCHAR(20) NOT NULL DEFAULT '', grade VARCHAR(12) NOT NULL DEFAULT '',
            notes VARCHAR(240) NOT NULL DEFAULT '',
            FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE CASCADE
        )$tail",
        "CREATE TABLE IF NOT EXISTS creator_finances (
            id $id, creator_id INT NOT NULL, month CHAR(7) NOT NULL, report_date DATE NULL,
            sales BIGINT NOT NULL DEFAULT 0, revenue BIGINT NOT NULL DEFAULT 0,
            retainer BIGINT NOT NULL DEFAULT 0, commission BIGINT NOT NULL DEFAULT 0, costs BIGINT NOT NULL DEFAULT 0,
            UNIQUE (creator_id, month), FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE CASCADE
        )$tail",
    ];
}
