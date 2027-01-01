<?php
declare(strict_types=1);

function customer_schema(bool $sqlite): array
{
    $engine = $sqlite ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    $index = $sqlite ? '' : ', INDEX customers_created (signup_date), INDEX customers_person (person_key, signup_date)';
    return [
        "CREATE TABLE IF NOT EXISTS customers (
            record_key CHAR(64) PRIMARY KEY, person_key CHAR(64) NOT NULL, email VARCHAR(254) NOT NULL DEFAULT '',
            product VARCHAR(255) NOT NULL DEFAULT '', status VARCHAR(80) NOT NULL DEFAULT '',
            billing_interval VARCHAR(80) NOT NULL DEFAULT '', signup_date DATE NOT NULL,
            renewal_date DATE NULL, cancellation_date DATE NULL, promo_code VARCHAR(255) NULL $index
        )$engine",
        ...($sqlite ? ['CREATE INDEX IF NOT EXISTS customers_created ON customers(signup_date)',
            'CREATE INDEX IF NOT EXISTS customers_person ON customers(person_key, signup_date)'] : []),
    ];
}

function customer_campaigns(): array
{
    $default = [
        ['id'=>'black-friday','name'=>'Black Friday','from'=>'2026-11-14','to'=>''],
        ['id'=>'global-launch','name'=>'Global Launch','from'=>'2026-11-09','to'=>''],
    ];
    return json_decode((string)setting('customer_campaigns', json_encode($default)), true) ?: [];
}

function customer_date(string $raw): ?string
{
    $raw = trim($raw);
    if ($raw === '') return null;
    if (valid_date($raw)) return $raw;
    if (preg_match('~^(\d{1,2})/(\d{1,2})/(\d{4})(?:\s+.*)?$~D', $raw, $m) && checkdate((int)$m[1], (int)$m[2], (int)$m[3])) {
        return sprintf('%04d-%02d-%02d', $m[3], $m[1], $m[2]);
    }
    if (preg_match('/^(\d{4}-\d\d-\d\d)[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:\s*(?:Z|UTC|[+-]\d\d:?\d\d))?$/D', $raw, $m) && valid_date($m[1])) {
        try {
            $date = new DateTimeImmutable($raw);
            $errors = DateTimeImmutable::getLastErrors();
            if ($errors === false || (!$errors['warning_count'] && !$errors['error_count'])) return $date->format('Y-m-d');
        } catch (Exception $e) {
            // The caller reports the invalid cell.
        }
    }
    return null;
}

function customer_csv(string $path): array
{
    $raw = file_get_contents($path);
    if ($raw === false || $raw === '') throw new InvalidArgumentException('The CSV is empty or could not be read.');
    if (str_starts_with($raw, "\xff\xfe") || str_starts_with($raw, "\xfe\xff")) $raw = mb_convert_encoding($raw, 'UTF-8', 'UTF-16');
    if (str_starts_with($raw, "\xef\xbb\xbf")) $raw = substr($raw, 3);
    if (!mb_check_encoding($raw, 'UTF-8') || str_contains($raw, "\0")) throw new InvalidArgumentException('Save the file as a UTF-8 CSV and try again.');

    $aliases = [
        'email'=>['email','customeremail','emailaddress','useremail','customeremailaddress','memberemail'],
        'source'=>['membershipid','subscriptionid','recordid','orderid','purchaseid','transactionid','paymentid','licenseid','id'],
        'person'=>['customerid','userid','memberid'],
        'signup_date'=>['created','createdat','createddate','datecreated','signupdate','signup','purchasedat','purchasedate','joinedat','date','startdate','subscriptioncreated'],
        'product'=>['product','productname','plan','planname','offering'],
        'status'=>['status','subscriptionstatus','membershipstatus','customerstatus'],
        'promo_code'=>['promocode','couponcode','discountcode','promotioncode'],
        'billing_interval'=>['interval','billinginterval','billingperiod','recurrence','frequency'],
        'renewal_date'=>['renewaldate','renewalat','renewat','renews','renewsdate','renewsat','nextrenewal','nextrenewaldate','nextbillingdate','renewedat','renewal'],
        'cancellation_date'=>['cancellationdate','canceldate','cancelledat','canceledat','cancelleddate','canceleddate','cancellation','endsat'],
    ];
    $stream = fopen('php://temp', 'w+b');
    fwrite($stream, $raw);
    try {
        $columns = [];
        foreach ([',', ';', "\t"] as $delimiter) {
            rewind($stream);
            do { $header = fgetcsv($stream, 0, $delimiter, '"', ''); } while ($header === [null]);
            if ($header === false) break;
            $normalized = array_map(fn($name)=>preg_replace('/[^a-z0-9]+/', '', strtolower(trim((string)$name))), $header);
            $candidate = [];
            foreach ($aliases as $field=>$names) {
                foreach ($names as $name) {
                    $index = array_search($name, $normalized, true);
                    if ($index !== false) { $candidate[$field] = $index; break; }
                }
            }
            if (isset($candidate['signup_date']) && (isset($candidate['email']) || isset($candidate['person']))) {
                $columns = $candidate;
                break;
            }
        }
        if (!$columns) throw new InvalidArgumentException('The CSV needs a Created date and an Email or Customer ID column.');

        $rows = [];
        $errors = [];
        $invalid = $duplicates = 0;
        $line = 1;
        while (($values = fgetcsv($stream, 0, $delimiter, '"', '')) !== false) {
            $line++;
            if ($line > 25001) throw new InvalidArgumentException('This CSV has more than 25,000 rows. Split it into smaller files.');
            if (!array_filter($values, fn($cell)=>trim((string)$cell) !== '')) continue;
            $row = [];
            foreach ($columns as $field=>$index) $row[$field] = trim((string)($values[$index] ?? ''));
            $email = strtolower($row['email'] ?? '');
            $person = $row['person'] ?? '';
            $source = $row['source'] ?? '';
            $problem = '';
            if (count($values) !== count($header)) $problem = 'Column count does not match the header.';
            elseif ($email !== '' && (strlen($email)>254 || !filter_var($email, FILTER_VALIDATE_EMAIL))) $problem = 'Email is invalid.';
            elseif ($email === '' && $person === '') $problem = 'Email or Customer ID is missing.';
            foreach (['signup_date','renewal_date','cancellation_date'] as $field) {
                if (!array_key_exists($field, $row)) continue;
                $date = customer_date($row[$field]);
                if ($date === null && ($row[$field] !== '' || $field === 'signup_date')) $problem = 'Check the ' . str_replace('_', ' ', $field) . '.';
                $row[$field] = $date;
            }
            if ($problem !== '') {
                $invalid++;
                if (count($errors)<15) $errors[] = ['row'=>$line,'message'=>$problem];
                continue;
            }
            unset($row['source'], $row['person']);
            if (array_key_exists('email', $row)) $row['email'] = $email;
            foreach (['product'=>255,'status'=>80,'billing_interval'=>80,'promo_code'=>255] as $field=>$length) {
                if (isset($row[$field])) $row[$field] = mb_substr($row[$field], 0, $length);
            }
            $row['person_key'] = hash('sha256', $email !== '' ? 'email:' . $email : 'customer:' . $person);
            $identity = $source !== '' ? ['record', $source] : [$row['person_key'], mb_strtolower($row['product'] ?? ''), $row['signup_date']];
            $key = hash('sha256', json_encode($identity, JSON_THROW_ON_ERROR));
            if (isset($rows[$key])) $duplicates++;
            $rows[$key] = $row;
        }
        return ['rows'=>$rows,'invalid'=>$invalid,'duplicates'=>$duplicates,'errors'=>$errors];
    } finally {
        fclose($stream);
    }
}

function customer_import_rows(array $rows, bool $write): array
{
    $counts = ['added'=>0,'updated'=>0,'unchanged'=>0];
    foreach (array_chunk($rows, 200, true) as $chunk) {
        $existing = array_column(db_all('SELECT * FROM customers WHERE record_key IN (' . db_in($chunk) . ')', array_keys($chunk)), null, 'record_key');
        foreach ($chunk as $key=>$fields) {
            $before = $existing[$key] ?? null;
            if ($before === null) {
                $counts['added']++;
                if ($write) db_insert('customers', ['record_key'=>$key] + $fields);
            } elseif (array_intersect_key($before, $fields) != $fields) {
                $counts['updated']++;
                if ($write) db_update('customers', $fields, 'record_key=?', [$key]);
            } else {
                $counts['unchanged']++;
            }
        }
    }
    return $counts;
}

function customer_signup_daily(string $from, string $to): array
{
    if ($from > $to) return [];
    return db_all(
        'SELECT signup_day AS day, COUNT(*) AS count FROM (SELECT MIN(signup_date) AS signup_day FROM customers GROUP BY person_key) first_signup
         WHERE signup_day BETWEEN ? AND ? GROUP BY signup_day ORDER BY signup_day',
        [$from, $to]
    );
}

function customer_report(string $from, string $to, string $query, int $page): array
{
    $coverage = setting('customer_data_through');
    $first = db_val('SELECT MIN(signup_date) FROM customers');
    $start = $from ?: $first;
    $last = $coverage ?: db_val('SELECT MAX(signup_date) FROM customers');
    $end = $to && $last ? min($to, $last) : ($to ?: $last);
    $daily = $start && $end ? customer_signup_daily($start, $end) : [];
    $completeEnd = min($end ?: date('Y-m-d'), date('Y-m-d', strtotime('-1 day')));
    if ($coverage && $completeEnd >= $coverage) $completeEnd = date('Y-m-d', strtotime($coverage . ' -1 day'));
    $completeDays = $start && $end && $start <= $completeEnd ? (int)(new DateTimeImmutable($start))->diff(new DateTimeImmutable($completeEnd))->days + 1 : 0;
    $total = $complete = 0;
    $best = null;
    foreach ($daily as &$point) {
        $point['count'] = (int)$point['count'];
        $total += $point['count'];
        if ($point['day'] <= $completeEnd) $complete += $point['count'];
        if ($best === null || $point['count'] > $best['count']) $best = $point;
    }
    unset($point);
    $where = '1=1'; $params = [];
    if ($from !== '') { $where .= ' AND signup_date>=?'; $params[] = $from; }
    if ($to !== '') { $where .= ' AND signup_date<=?'; $params[] = $to; }
    if ($query !== '') {
        $where .= " AND (LOWER(email) LIKE ? ESCAPE '!' OR LOWER(product) LIKE ? ESCAPE '!' OR LOWER(status) LIKE ? ESCAPE '!' OR LOWER(billing_interval) LIKE ? ESCAPE '!' OR LOWER(promo_code) LIKE ? ESCAPE '!')";
        $pattern = '%' . strtr(mb_strtolower($query), ['!'=>'!!','%'=>'!%','_'=>'!_']) . '%';
        array_push($params, $pattern, $pattern, $pattern, $pattern, $pattern);
    }
    $offset = $page * 25;
    $rows = db_all("SELECT email, product, status, billing_interval, signup_date, renewal_date, cancellation_date, promo_code FROM customers
        WHERE $where ORDER BY signup_date DESC, record_key LIMIT 26 OFFSET $offset", $params);
    return ['daily'=>$daily,'total'=>$total,'average'=>$completeDays ? round($complete/$completeDays, 1) : null,
        'complete_days'=>$completeDays,'best'=>$best,'from'=>$start,'to'=>$end,'coverage'=>$coverage,
        'partial_day'=>$coverage && $start && $end && $coverage >= $start && $coverage <= $end ? $coverage : null,
        'records'=>array_slice($rows,0,25),'more'=>count($rows)>25,'page'=>$page];
}

function customer_promo_report(?string $from, ?string $to, bool $allTime = false): array
{
    if (!$from || !$to || $from > $to) return ['codes'=>[], 'daily'=>[]];
    $codes = db_all("SELECT UPPER(TRIM(promo_code)) AS code, COUNT(*) AS uses, COUNT(DISTINCT person_key) AS customers
        FROM customers WHERE signup_date BETWEEN ? AND ? GROUP BY UPPER(TRIM(promo_code)) ORDER BY uses DESC, code", [$from, $to]);
    $daily = db_all("SELECT signup_date AS day, COUNT(*) AS count FROM customers
        WHERE signup_date BETWEEN ? AND ? AND TRIM(promo_code) <> '' GROUP BY signup_date ORDER BY signup_date", [$from, $to]);
    $manual = $allTime ? json_decode((string)setting('customer_promo_attribution', ''), true) : null;
    if ($manual && valid_date($manual['through'] ?? '') && $from <= $manual['through'] && $to >= $manual['through']) {
        $eligible = (int)db_val("SELECT COUNT(*) FROM customers WHERE signup_date BETWEEN ? AND ?
            AND (promo_code IS NULL OR TRIM(promo_code) = '')", [$from, $manual['through']]);
        if ($eligible >= (int)$manual['sales']) {
            $remaining = 0;
            $known = [];
            foreach ($codes as $row) {
                if ($row['code'] === null || $row['code'] === '') $remaining += (int)$row['uses'];
                else $known[] = $row;
            }
            $codes = [
                ['code'=>'Black Friday', 'uses'=>(int)$manual['sales'], 'customers'=>null, 'manual'=>true],
                ['code'=>'', 'uses'=>$eligible - (int)$manual['sales'], 'customers'=>null],
                ...$known,
            ];
            if ($remaining > $eligible) $codes[] = ['code'=>null, 'uses'=>$remaining - $eligible, 'customers'=>null];
        }
    }
    return ['codes'=>$codes, 'daily'=>$daily];
}
