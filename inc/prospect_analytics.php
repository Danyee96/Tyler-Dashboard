<?php
declare(strict_types=1);

const PROSPECT_ANALYTICS_LIMIT = 40;

function prospect_analytics_supported(string $url): bool
{
    return (bool)preg_match('~^https?://(?:www\.|m\.)?youtube\.com/(?:@[^/?#]+|channel/UC[A-Za-z0-9_-]{22}|watch)(?:/(?:videos|shorts|streams|featured))?/?(?:[?#].*)?$~iD', $url);
}

function prospect_analytics_due(array $details, int $time, int $interval): bool
{
    $source = $details['url'] ?? '';
    if (!prospect_analytics_supported($source)) return false;
    $last = strtotime($details['analytics_at'] ?? '') ?: 0;
    $attempt = strtotime($details['analytics_attempt_at'] ?? '') ?: 0;
    if (($details['analytics_attempt_source'] ?? $source) === $source && $attempt > $time - min($interval, 3600)) return false;
    return ($details['analytics_source'] ?? $source) !== $source || $last <= $time - $interval;
}

function prospect_analytics_active(array $details, int $time): bool
{
    $job = $details['analytics_job'] ?? [];
    return ($job['source'] ?? null) === ($details['url'] ?? '') && ($job['started'] ?? 0) >= $time - 600;
}

function prospect_analytics_account(string $url): array
{
    $parts = parse_url($url);
    if (!in_array(strtolower($parts['host'] ?? ''), ['youtube.com','www.youtube.com','m.youtube.com'], true)) {
        throw new InvalidArgumentException('Enter a YouTube channel URL to fetch analytics.');
    }
    if (($parts['path'] ?? '') === '/watch') {
        parse_str($parts['query'] ?? '', $query);
        $video = $query['v'] ?? '';
        if (!is_string($video) || !preg_match('/^[A-Za-z0-9_-]{11}$/D', $video)) throw new InvalidArgumentException('Enter a valid YouTube channel or video URL.');
        $curl = curl_init('https://www.youtube.com/oembed?' . http_build_query(['url'=>'https://www.youtube.com/watch?v='.$video,'format'=>'json']));
        curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>10,CURLOPT_CONNECTTIMEOUT=>5,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS]);
        $response = curl_exec($curl);
        $code = curl_getinfo($curl, CURLINFO_HTTP_CODE);
        curl_close($curl);
        $channel = $response && $code === 200 ? (json_decode($response, true)['author_url'] ?? '') : '';
        if (!$channel || $channel === $url) throw new InvalidArgumentException('Unable to resolve this video. Enter the creator’s YouTube channel URL.');
        if (!preg_match('~^https://(?:www\.)?youtube\.com/(?:@[^/?#]+|channel/UC[A-Za-z0-9_-]{22})/?$~i', $channel)) throw new InvalidArgumentException('Enter the creator’s YouTube channel URL.');
        $url = $channel;
    }
    $url = preg_replace('~/(videos|shorts|streams|featured)/?$~i', '', strtok($url, '?#'));
    return ['platform'=>'youtube'] + social_identity('youtube', $url);
}

function prospect_analytics_metrics(array $account, array $rows, int $asOf): array
{
    // The channel actor returns both ISO dates and relative listing dates.
    $relative = false;
    foreach ($rows as &$row) {
        if (!is_array($row)) continue;
        $date = $row['publishedAt'] ?? $row['date'] ?? '';
        if (is_string($date) && preg_match('/^(?:streamed |premiered )?(\d+) (second|minute|hour|day|week|month|year)s? ago$/i', trim($date), $match)) {
            $timestamp = (new DateTimeImmutable('@'.$asOf))->modify('-'.(int)$match[1].' '.strtolower($match[2]));
            $row['publishedAt'] = $timestamp->format('Y-m-d\TH:i:s\Z');
            $relative = true;
        }
    }
    unset($row);
    $posts = social_feed_parse($account, $rows);
    usort($posts, fn($a,$b) => strcmp($b['published_at'], $a['published_at']));
    $metrics = [];
    try { $metrics['subs'] = social_parse($account, $rows)['followers']; }
    catch (RuntimeException $e) { /* Public subscriber counts may be hidden. */ }
    $views = array_values(array_filter(array_map(fn($post) => $post['preview']['views'] ?? null, array_slice($posts, 0, 20)), fn($v) => $v !== null));
    if ($views) $metrics['views'] = (int)round(array_sum($views) / count($views));
    if ($posts) {
        $cutoff = $asOf - 30 * 86400;
        $count = count(array_filter($posts, fn($post) => strtotime($post['published_at'] . ' UTC') >= $cutoff));
        $partial = count($rows) >= PROSPECT_ANALYTICS_LIMIT || count($posts) < count($rows);
        $metrics['frequency'] = ($partial ? 'At least ' : ($relative ? 'Approx. ' : '')) . $count . ' uploads / 30 days';
    }
    if (!$metrics) throw new RuntimeException('No usable public analytics were returned for this channel.');
    return $metrics + ['analytics_at'=>gmdate('c', $asOf), 'analytics_sample'=>count($views)];
}

function prospect_analytics_save(array $row, array $details): array
{
    if (!db_update('creator_prospects', ['details'=>json_encode($details, JSON_THROW_ON_ERROR), 'revision'=>(int)$row['revision']+1], 'id=? AND revision=?', [$row['id'], $row['revision']])) {
        throw new RuntimeException('Prospect changed during sync. Please retry.');
    }
    return ['id'=>(int)$row['id'], 'details'=>$details, 'revision'=>(int)$row['revision']+1];
}

function prospect_analytics_sync(array $row, bool $start): array
{
    $details = json_decode($row['details'], true, flags: JSON_THROW_ON_ERROR);
    $job = $details['analytics_job'] ?? [];
    $source = $details['url'] ?? '';
    if (($job['source'] ?? '') !== $source || ($job['started'] ?? 0) < time()-600) $job = [];
    if (!$job && !$start) {
        $status = !empty($details['analytics_error']) ? 'error' : (!empty($details['analytics_at']) ? 'done' : 'idle');
        return ['status'=>$status, 'details'=>$details, 'revision'=>(int)$row['revision'], 'id'=>(int)$row['id']];
    }
    if (!$job) {
        $details['analytics_attempt_at'] = gmdate('c');
        $details['analytics_attempt_source'] = $source;
    }
    try { $account = prospect_analytics_account($job['url'] ?? $source); }
    catch (InvalidArgumentException $e) {
        unset($details['analytics_job']);
        $details['analytics_error'] = $e->getMessage();
        return ['status'=>'error'] + prospect_analytics_save($row, $details);
    }
    if (!$job) {
        $details['analytics_job'] = ['url'=>$account['profile_url'], 'source'=>$source, 'started'=>time()];
        $claimed = prospect_analytics_save($row, $details);
        $row['revision'] = $claimed['revision'];
        try {
            $input = social_actor_input($account);
            $input['maxResults'] = PROSPECT_ANALYTICS_LIMIT;
            $input['maxResultsShorts'] = PROSPECT_ANALYTICS_LIMIT;
            $run = apify_request('POST', '/acts/' . SOCIAL_PLATFORMS['youtube']['actor'] . '/runs', $input, [
                'timeout'=>240, 'maxItems'=>PROSPECT_ANALYTICS_LIMIT*2,
                'maxTotalChargeUsd'=>max(0.01, min(1, (float)(social_config()['max_run_cost_usd'] ?? 0.05)*8)),
            ])['data'] ?? [];
            if (!preg_match('/^[A-Za-z0-9_-]+$/D', $run['id'] ?? '')) throw new RuntimeException('Provider did not return a sync job.');
            $details['analytics_job']['run'] = $run['id'];
            unset($details['analytics_error']);
            return ['status'=>'syncing'] + prospect_analytics_save($row, $details);
        } catch (RuntimeException $e) {
            unset($details['analytics_job']);
            $details['analytics_error'] = $e->getMessage();
            return ['status'=>'error'] + prospect_analytics_save($row, $details);
        }
    }
    if (empty($job['run'])) return ['status'=>'syncing'];
    try {
        $run = apify_request('GET', '/actor-runs/' . $job['run'])['data'] ?? [];
        if (in_array($run['status'] ?? '', ['READY','RUNNING','TIMING-OUT','ABORTING'], true)) return ['status'=>'syncing'];
        if (($run['status'] ?? '') !== 'SUCCEEDED') throw new RuntimeException('Channel sync failed or timed out. Please retry.');
        $dataset = $run['defaultDatasetId'] ?? '';
        if (!preg_match('/^[A-Za-z0-9_-]+$/D', $dataset)) throw new RuntimeException('Provider returned no dataset.');
        $rows = apify_request('GET', '/datasets/' . $dataset . '/items', null, ['clean'=>'true','limit'=>PROSPECT_ANALYTICS_LIMIT*2]);
        $details = array_replace($details, prospect_analytics_metrics($account, $rows, time()));
        $details['analytics_source'] = $source;
        unset($details['analytics_job'], $details['analytics_error']);
        return ['status'=>'done'] + prospect_analytics_save($row, $details);
    } catch (RuntimeException $e) {
        unset($details['analytics_job']);
        $details['analytics_error'] = $e->getMessage();
        return ['status'=>'error'] + prospect_analytics_save($row, $details);
    }
}


/** Collect in-flight jobs first, then start a bounded number of due prospects. */
function prospect_analytics_tick(int $limit = 3): int
{
    if (!social_enabled()) return 0;
    $lock = fopen(APP_ROOT . '/storage/prospect-analytics.lock', 'c');
    if (!$lock) throw new RuntimeException('Could not open prospect sync lock.');
    try {
        if (!flock($lock, LOCK_EX | LOCK_NB)) return 0;
        $time = time();
        $active = [];
        $due = [];
        foreach (db_all('SELECT * FROM creator_prospects ORDER BY id') as $row) {
            $details = json_decode($row['details'], true, flags: JSON_THROW_ON_ERROR);
            if (prospect_analytics_active($details, $time)) $active[] = $row;
            elseif (!in_array($row['stage'], ['Denied', 'On Hold'], true) && prospect_analytics_due($details, $time, social_interval())) {
                $due[] = $row;
            }
        }
        $processed = 0;
        $running = count($active);
        foreach (array_slice($active, 0, $limit) as $row) {
            try {
                $result = prospect_analytics_sync($row, false);
                if ($result['status'] !== 'syncing') { $running--; $processed++; }
            } catch (RuntimeException $e) {
                // Another request may have edited or collected the same prospect.
            }
        }
        foreach (array_slice($due, 0, max(0, $limit - $running)) as $row) {
            try { prospect_analytics_sync($row, true); $processed++; }
            catch (RuntimeException $e) { /* Retry on a later scheduler pass. */ }
        }
        return $processed;
    } finally {
        fclose($lock);
    }
}
