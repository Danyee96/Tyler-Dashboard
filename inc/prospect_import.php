<?php
declare(strict_types=1);

function prospect_channel_key(string $url): ?string
{
    return $url === '' ? null : hash('sha256', strtolower(rtrim(preg_replace('~^https?://(?:www\.)?~i', '', $url), '/')));
}

function prospect_import_xml(ZipArchive $zip, string $path, bool $optional = false): ?SimpleXMLElement
{
    $stat = $zip->statName($path);
    if (!$stat && $optional) return null;
    if (!$stat || $stat['size'] > 12 * 1024 * 1024) throw new InvalidArgumentException('Invalid or oversized Excel worksheet.');
    $xml = $zip->getFromName($path);
    if ($xml === false || stripos($xml, '<!DOCTYPE') !== false) throw new InvalidArgumentException('Invalid Excel XML.');
    $parsed = simplexml_load_string($xml, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
    if ($parsed === false) throw new InvalidArgumentException('Cannot read the Excel workbook.');
    return $parsed;
}

function prospect_import_relationships(ZipArchive $zip, string $path): array
{
    $map = [];
    $xml = prospect_import_xml($zip, $path, true);
    foreach ($xml?->children() ?? [] as $rel) $map[(string)$rel['Id']] = (string)$rel['Target'];
    return $map;
}

function prospect_import_xlsx(string $path): array
{
    $zip = new ZipArchive();
    if ($zip->open($path) !== true) throw new InvalidArgumentException('Choose a readable .xlsx workbook.');
    try {
        $book = prospect_import_xml($zip, 'xl/workbook.xml');
        $relationships = prospect_import_relationships($zip, 'xl/_rels/workbook.xml.rels');
        $strings = [];
        $shared = prospect_import_xml($zip, 'xl/sharedStrings.xml', true);
        foreach ($shared?->si ?? [] as $item) {
            $strings[] = implode('', array_map('strval', $item->xpath('.//*[local-name()="t"]')));
        }
        $styles = prospect_import_xml($zip, 'xl/styles.xml', true);
        $percentFormats = [9=>true, 10=>true];
        foreach ($styles?->numFmts?->numFmt ?? [] as $format) {
            if (str_contains((string)$format['formatCode'], '%')) $percentFormats[(int)$format['numFmtId']] = true;
        }
        $percentStyles = [];
        foreach ($styles?->cellXfs?->xf ?? [] as $xf) $percentStyles[] = isset($percentFormats[(int)$xf['numFmtId']]);
        $sheets = [];
        foreach ($book->sheets->sheet as $sheet) {
            if (count($sheets) >= 30) throw new InvalidArgumentException('Import at most 30 worksheets at a time.');
            $id = (string)$sheet->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'];
            $target = $relationships[$id] ?? '';
            $file = str_starts_with($target, '/') ? ltrim($target, '/') : 'xl/' . $target;
            if (!preg_match('~^xl/worksheets/[^/]+\.xml$~', $file)) throw new InvalidArgumentException('Unsupported worksheet location.');
            $xml = prospect_import_xml($zip, $file);
            $links = prospect_import_relationships($zip, dirname($file) . '/_rels/' . basename($file) . '.rels');
            $hyperlinks = [];
            foreach ($xml->hyperlinks->hyperlink ?? [] as $link) {
                $ref = (string)$link['ref'];
                $rel = (string)$link->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'];
                if (isset($links[$rel]) && preg_match('~^(https?://|mailto:)~i', $links[$rel])) $hyperlinks[$ref] = preg_replace('~^mailto:~i', '', $links[$rel]);
            }
            $rows = [];
            foreach ($xml->sheetData->row ?? [] as $row) {
                $cells = [];
                foreach ($row->c as $cell) {
                    $ref = (string)$cell['r'];
                    $column = preg_replace('/\d+$/', '', $ref);
                    $value = (string)$cell->v;
                    if ((string)$cell['t'] === 's') $value = $strings[(int)$value] ?? '';
                    elseif ((string)$cell['t'] === 'inlineStr') $value = implode('', array_map('strval', $cell->xpath('.//*[local-name()="t"]')));
                    elseif (($percentStyles[(int)$cell['s']] ?? false) && is_numeric($value)) $value = (string)round((float)$value * 100, 2) . '%';
                    if (isset($hyperlinks[$ref])) $value = $hyperlinks[$ref];
                    if (trim($value) !== '') $cells[$column] = $value;
                }
                if ($cells) $rows[(int)$row['r']] = $cells;
                if (count($rows) > 10000) throw new InvalidArgumentException('Import at most 10,000 rows per worksheet.');
            }
            $sheets[(string)$sheet['name']] = $rows;
        }
        return $sheets;
    } finally {
        $zip->close();
    }
}

function prospect_import_csv(string $path): array
{
    $file = fopen($path, 'rb');
    if (!$file) throw new InvalidArgumentException('Cannot read CSV.');
    try {
        $rows = [];
        while (($row = fgetcsv($file, 0, ',', '"', '')) !== false) {
            $rows[count($rows) + 1] = $row;
            if (count($rows) > 10001) throw new InvalidArgumentException('Import at most 10,000 rows.');
        }
        return ['CSV'=>$rows];
    } finally {
        fclose($file);
    }
}

function prospect_import_header(string $value): string
{
    return strtolower(preg_replace('/[^a-z0-9]+/i', '', $value));
}

function prospect_import_stage(string $value): ?string
{
    return [
        'prospects'=>'Prospects', 'creatorprospecting'=>'Prospects', 'outreachready'=>'Outreach Ready',
        'prospectoutreach'=>'Outreach Ready', 'reachedout'=>'Reached Out', 'incommunications'=>'In Communications',
        'readytoactivate'=>'Ready to Activate', 'readytoactivateprospects'=>'Ready to Activate',
        'offerssent'=>'Offer Sent', 'offersent'=>'Offer Sent', 'onboarding'=>'Onboarding',
        'onhold'=>'On Hold', 'denied'=>'Denied', 'deniedprospects'=>'Denied', 'deniedcreators'=>'Denied',
    ][prospect_import_header($value)] ?? null;
}

function prospect_import_number(string $value, int $limit, bool $decimal = false): int|float|null
{
    if ($value === '') return null;
    $number = str_replace([',', '$', '%', ' '], '', $value);
    if (!is_numeric($number) || !is_finite((float)$number) || (float)$number < 0 || (float)$number > $limit ||
        (!$decimal && floor((float)$number) !== (float)$number)) {
        throw new InvalidArgumentException('Invalid numeric value: ' . mb_substr($value, 0, 40));
    }
    return $decimal ? round((float)$number, 2) : (int)$number;
}

function prospect_import_date(string $value): string
{
    if ($value === '') return '';
    if (is_numeric($value) && (float)$value >= 1 && (float)$value <= 2958465) {
        $value = (new DateTimeImmutable('1899-12-30'))->modify('+' . (int)$value . ' days')->format('Y-m-d');
    }
    if (!valid_date($value)) throw new InvalidArgumentException('Use YYYY-MM-DD for dates.');
    return $value;
}

function prospect_import_rows(string $path, string $extension, string $defaultStage): array
{
    if (!in_array($extension, ['xlsx','csv'], true)) throw new InvalidArgumentException('Choose an XLSX or CSV file.');
    if (!prospect_import_stage($defaultStage)) throw new InvalidArgumentException('Choose a valid default stage.');
    $sheets = $extension === 'xlsx' ? prospect_import_xlsx($path) : prospect_import_csv($path);
    $records = [];
    $errors = [];
    foreach ($sheets as $sheet=>$rows) {
        if (!$rows) continue;
        $headerRow = array_key_first($rows);
        $headers = array_map('prospect_import_header', $rows[$headerRow]);
        unset($rows[$headerRow]);
        foreach ($rows as $index=>$cells) {
            $values = [];
            foreach ($headers as $column=>$header) $values[$header] = trim((string)($cells[$column] ?? ''));
            if (!array_filter($values, fn($value)=>$value !== '')) continue;
            $get = function (string ...$keys) use ($values): string {
                foreach ($keys as $key) if (($values[$key] ?? '') !== '') return $values[$key];
                return '';
            };
            try {
                $name = $get('username','creatorname','creator','name');
                if ($name === '' || mb_strlen($name) > 120) throw new InvalidArgumentException('Missing or invalid creator name.');
                $url = $get('sociallink','channelurl','channel','url','socialchannelurl');
                if ($url !== '' && (!preg_match('~^https?://~i', $url) || !filter_var($url, FILTER_VALIDATE_URL) || strlen($url) > 1000)) throw new InvalidArgumentException('Enter a valid channel URL.');
                $stage = prospect_import_stage($get('stage','pipelinestatus','status') ?: $sheet) ?? prospect_import_stage($defaultStage);
                $checked = fn($value) => in_array(strtolower($value), ['1','1.0','true','yes','checked','x'], true);
                $follow = (int)$checked($get('secondaryfollowup')) + (int)$checked($get('thirdfollowup'));
                if ($stage === 'Outreach Ready') {
                    if ($checked($get('creatorreplied'))) $stage = 'In Communications';
                    elseif ($checked($get('reachedout')) || $follow) $stage = 'Reached Out';
                }
                $market = ucfirst(strtolower($get('market')));
                if (!in_array($market, ['Stocks','Crypto','Both'], true)) $market = 'Unspecified';
                $notes = $get('notes');
                $focus = $get('focus');
                if ($focus !== '') $notes = trim($notes . "\nFocus: " . $focus);
                $details = [
                    'url'=>$url,'market'=>$market,'contact'=>mb_substr($get('contactmethod','contactmethodaddress','contact','email'),0,255),
                    'subs'=>prospect_import_number($get('subscribers','subs'),999999999999),
                    'views'=>prospect_import_number($get('sampleaverageviews','averageviews','avgviews','views'),999999999999),
                    'ask'=>prospect_import_number($get('retainerask','retaineraskusd'),999999999,true),
                    'retainer'=>prospect_import_number($get('retainerofferprice','proposedretainer','retainer','monthlyretainer'),999999999,true),
                    'commission'=>prospect_import_number($get('commission','commissionpercent'),100,true),
                    'frequency'=>mb_substr($get('postingfrequency','uploadagesinchannelsnapshot'),0,120),
                    'criteria'=>mb_substr($get('criteriareview','criteria'),0,240),
                    'meeting'=>prospect_import_date($get('meetingdate')),
                    'outreach'=>prospect_import_date($get('firstoutreach','outreachdate')),
                    'nextFollow'=>prospect_import_date($get('nextfollowup','nextfollowupdate')),
                    'follow'=>$get('followups') !== '' ? prospect_import_number($get('followups'),100000) : $follow,
                    'target'=>prospect_import_date($get('targetactivationdate')),
                    'offerDate'=>prospect_import_date($get('offerdate')),
                    'term'=>mb_substr($get('term','partnershipterm'),0,120),
                    'next'=>mb_substr($get('nextstep'),0,240),
                    'priority'=>in_array($get('priority'),['High','Medium','Low'],true) ? $get('priority') : '',
                    'reason'=>mb_substr($get('reason'),0,500),'fall'=>mb_substr($get('falloffstep','previousstage'),0,120),
                    'deniedDate'=>prospect_import_date($get('datedenied','denieddate')),
                    'revisit'=>prospect_import_date($get('revisitdate')),
                    'notes'=>mb_substr($notes,0,5000),
                    'history'=>[date('Y-m-d') . ' · Imported from ' . $sheet],
                ];
                $records[] = ['name'=>$name,'stage'=>$stage,'channel_key'=>prospect_channel_key($url),
                    'details'=>$details,'sheet'=>$sheet];
            } catch (InvalidArgumentException $e) {
                $errors[] = ['sheet'=>$sheet,'row'=>$index,'message'=>$e->getMessage()];
            }
        }
    }
    return ['records'=>$records,'errors'=>$errors];
}

function prospect_import_save(array $records, bool $apply): array
{
    $existing = db_all('SELECT name, channel_key FROM creator_prospects');
    $channels = [];
    $names = [];
    foreach ($existing as $row) {
        if ($row['channel_key']) $channels[$row['channel_key']] = true;
        $names[mb_strtolower(trim($row['name']))] = true;
    }
    $added = 0;
    $duplicates = 0;
    $stages = [];
    foreach ($records as $record) {
        $nameKey = mb_strtolower($record['name']);
        $key = $record['channel_key'];
        if (($key && isset($channels[$key])) || isset($names[$nameKey])) {
            $duplicates++;
            continue;
        }
        if ($apply) db_insert('creator_prospects', [
            'name'=>$record['name'],'stage'=>$record['stage'],'channel_key'=>$key,
            'details'=>json_encode($record['details'], JSON_THROW_ON_ERROR),
        ]);
        if ($key) $channels[$key] = true;
        $names[$nameKey] = true;
        $added++;
        $stages[$record['stage']] = ($stages[$record['stage']] ?? 0) + 1;
    }
    return compact('added','duplicates','stages');
}
