<?php

namespace App\Services;

use App\Console\Commands\BackupFiles;
use App\Console\Commands\BackupOffsite;
use App\Models\BalanceAccount;
use App\Models\BalanceEntry;
use App\Models\BusinessTransaction;
use App\Models\DiscordPost;
use App\Models\Gold;
use App\Models\RucoyAccount;
use App\Services\Backup\BackupFolder;
use App\Services\Backup\RestoreCheck;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * The weekly brief: the last 7 days of the business compared with before, plus the things
 * that need you (slow listings, overdue payments, gold not received, wallets to check).
 * Plain rules on your own numbers, so it's free and always the same for the same data.
 */
class BusinessBrief
{
    /** A listing is slow once it's been up this many times your usual days-to-sell. */
    private const SLOW_FACTOR = 1.5;

    /** …and at least this many days. */
    private const SLOW_MIN_DAYS = 7;

    /** Check a wallet against the bank at least this often. */
    private const CHECK_EVERY_DAYS = 7;

    /** @return array<string, mixed> */
    public static function build(?CarbonImmutable $today = null): array
    {
        $today ??= CarbonImmutable::now(BalanceInterest::ZONE)->startOfDay();
        $from     = $today->subDays(6);            // the last 7 days, today included
        $prevFrom = $from->subDays(7);
        $end      = $today->addDay();

        $week = self::sold($from, $end);
        $prev = self::sold($prevFrom, $from);
        $usualGold = self::goldMargin(self::sold($today->subDays(60), $from)->where('type', 'gold'));
        $weekGold  = self::goldMargin($week->where('type', 'gold'));

        $insights = collect()
            ->push(self::profitInsight($week, $prev))
            ->push(self::goldMarginInsight($weekGold, $usualGold, $week->where('type', 'gold')->count()))
            ->merge(self::slowListings($today))
            ->merge(self::overduePayments($today))
            ->merge(self::goldNotReceived($today))
            ->push(self::awaitingPricing())
            ->merge(self::wallets($today))
            ->push(self::stash())
            ->push(self::offsiteBackup($today))
            ->push(self::backupRestore($today))
            ->push(self::waitingLeads())
            ->push(self::discordServers($today))
            ->filter()->values();

        $order = ['bad' => 0, 'warn' => 1, 'good' => 2, 'info' => 3];

        return [
            'from'    => $from->format('Y-m-d'),
            'to'      => $today->format('Y-m-d'),
            // Monday of this week, so the app knows when there's a new brief to read
            'week'    => $today->startOfWeek(CarbonImmutable::MONDAY)->format('Y-m-d'),
            'summary' => [
                'profit'         => round(self::profit($week), 2),
                'prev_profit'    => round(self::profit($prev), 2),
                'accounts_sold'  => $week->where('type', 'account')->count(),
                'gold_sold'      => $week->where('type', 'gold')->count(),
                'gold_margin'    => $weekGold !== null ? round($weekGold * 100, 1) : null,
                'usual_gold_margin' => $usualGold !== null ? round($usualGold * 100, 1) : null,
            ],
            'insights' => $insights->sortBy(fn ($i) => $order[$i['level']])->values()->all(),
        ];
    }

    /** Sold (archived) accounts and gold trades between two Manila days ($to not included). */
    private static function sold(CarbonImmutable $from, CarbonImmutable $to): Collection
    {
        return BusinessTransaction::archived()->whereIn('type', ['account', 'gold'])
            ->where('archived_at', '>=', $from->utc())->where('archived_at', '<', $to->utc())
            ->get();
    }

    private static function profit(Collection $sold): float
    {
        return (float) $sold->sum('price_php') - (float) $sold->sum('cost_php');
    }

    private static function goldMargin(Collection $gold): ?float
    {
        $priced = $gold->filter(fn ($t) => (float) $t->price_php > 0 && $t->cost_php !== null);
        $price  = (float) $priced->sum('price_php');

        return $price > 0 ? ($price - (float) $priced->sum('cost_php')) / $price : null;
    }

    private static function insight(string $key, string $level, string $title, string $detail, ?string $link = null): array
    {
        return compact('key', 'level', 'title', 'detail', 'link');
    }

    private static function peso(float $v): string
    {
        return ($v < 0 ? '−₱' : '₱') . number_format(abs($v), 0);
    }

    private static function profitInsight(Collection $week, Collection $prev): array
    {
        $now    = self::profit($week);
        $before = self::profit($prev);
        $sales  = $week->count();
        if ($sales === 0) {
            return self::insight('profit', 'warn', 'No sales in the last 7 days',
                'Nothing was sold this week' . ($prev->count() ? ' (the week before made ' . self::peso($before) . ').' : '.'), '/business/transactions');
        }
        $diff  = $now - $before;
        $parts = [];
        foreach (['account' => 'account', 'gold' => 'gold trade'] as $type => $label) {
            $n = $week->where('type', $type)->count();
            if ($n) {
                $parts[] = $n . ' ' . $label . ($n === 1 ? '' : 's') . ' (' . self::peso(self::profit($week->where('type', $type))) . ')';
            }
        }

        return self::insight('profit', $diff >= 0 ? 'good' : 'warn',
            self::peso($now) . ' profit this week, ' . ($diff >= 0 ? 'up ' : 'down ') . self::peso(abs($diff)) . ' from last week',
            'Sold ' . implode(' and ', $parts) . '.', '/business');
    }

    private static function goldMarginInsight(?float $week, ?float $usual, int $count): ?array
    {
        if ($week === null || $usual === null || $count === 0) {
            return null;
        }
        $pts = ($week - $usual) * 100;
        if (abs($pts) < 2) {
            return null; // about the same: nothing to say
        }

        return $pts < 0
            ? self::insight('gold_margin', 'warn', sprintf('Gold margin dropped to %.1f%%', $week * 100),
                sprintf('Your usual is %.1f%% (last 60 days). Buy cheaper or raise your sell rate; see the Price Guide when adding gold.', $usual * 100), '/business/transactions')
            : self::insight('gold_margin', 'good', sprintf('Gold margin up to %.1f%%', $week * 100),
                sprintf('Better than your usual %.1f%%.', $usual * 100));
    }

    /** Listed accounts up for much longer than you usually take to sell. */
    private static function slowListings(CarbonImmutable $today): array
    {
        $days = PriceGuide::soldAccounts()->pluck('days_to_sell')->filter(fn ($d) => $d !== null);
        $usual = $days->count() ? $days->avg() : null;
        $limit = max(self::SLOW_MIN_DAYS, ($usual ?? self::SLOW_MIN_DAYS) * self::SLOW_FACTOR);

        return RucoyAccount::active()->where('listing_hidden', false)->whereNotNull('listed_at')->get()
            ->map(fn ($a) => ['a' => $a, 'days' => (int) floor($a->listed_at->diffInHours($today->utc()) / 24)])
            ->filter(fn ($x) => $x['days'] >= $limit)
            ->sortByDesc('days')
            ->map(fn ($x) => self::insight('slow_listing:' . $x['a']->id, 'warn',
                ($x['a']->description ?: 'An account') . ' has been listed ' . $x['days'] . ' days',
                ($usual !== null ? sprintf('You usually sell in %.0f days. ', $usual) : '')
                    . self::slowAdvice(WebsiteStats::viewsOf($x['a']->id), $x['days']), '/business/transactions'))
            ->values()->all();
    }

    /**
     * What to do about a slow listing, using its website views when known: plenty of views but
     * no sale usually means the price; few views means people aren't seeing it.
     */
    private static function slowAdvice(?int $views, int $days): string
    {
        if ($views === null) {
            return 'Consider a lower price, a fresh screenshot, or posting it again.';
        }
        $perWeek = $views / max(1, $days / 7);
        if ($views >= 10 && $perWeek >= 3) {
            return "Viewed {$views} times on the website but not sold: the price is probably the problem.";
        }

        return "Only {$views} website view" . ($views === 1 ? '' : 's') . ': post it again or share the link more.';
    }

    /** Accounts whose payment date has passed and aren't fully paid. */
    private static function overduePayments(CarbonImmutable $today): array
    {
        return RucoyAccount::active()->whereNotNull('payment_date')
            ->where('payment_date', '<', $today->format('Y-m-d'))
            ->where('payment_status', '!=', 'fully_paid')
            ->orderBy('payment_date')->get()
            ->map(fn ($a) => self::insight('overdue:' . $a->id, 'bad',
                'Payment overdue: ' . ($a->description ?: $a->email),
                'Was due ' . CarbonImmutable::parse($a->payment_date)->format('M j')
                    . ' (' . str_replace('_', ' ', $a->payment_status) . ').', '/business/transactions'))
            ->all();
    }

    /** Gold trades still waiting for the buyer's gold after a week. */
    private static function goldNotReceived(CarbonImmutable $today): array
    {
        return BusinessTransaction::active()->where('type', 'gold')->whereNull('system_key')
            ->whereNotNull('price_gold_received')->whereColumn('price_gold_received', '<', 'price_gold')
            ->where('date', '<=', $today->subDays(7)->format('Y-m-d'))
            ->orderBy('date')->get()
            ->map(function ($t) use ($today) {
                $left = (float) $t->price_gold - (float) $t->price_gold_received;

                return self::insight('gold_pending:' . $t->id, 'warn',
                    ($t->description ?: 'A gold trade') . ': ' . self::gold($left) . ' still not received',
                    'Started ' . (int) CarbonImmutable::parse($t->date->format('Y-m-d'))->diffInDays($today) . ' days ago.', '/business/transactions');
            })->all();
    }

    private static function awaitingPricing(): ?array
    {
        $n = BusinessTransaction::active()->whereIn('type', ['account', 'gold'])->whereNull('price_php')->count();

        return $n ? self::insight('awaiting_pricing', 'info', $n . ' item' . ($n === 1 ? '' : 's') . ' awaiting pricing',
            'Add the rates so your profit and net worth are complete.', '/business/transactions') : null;
    }

    /** Wallets below zero, and wallets not checked against the bank lately. */
    private static function wallets(CarbonImmutable $today): array
    {
        $balances = BalanceEntry::selectRaw("account, SUM(CASE WHEN type = 'add' THEN amount ELSE -amount END) as b")
            ->groupBy('account')->pluck('b', 'account');
        $visible = BalanceAccount::whereNull('hidden_at')->orderBy('sort_order')->get()
            ->filter(fn ($a) => isset($balances[$a->code]));

        $out = $visible->filter(fn ($a) => (float) $balances[$a->code] < -0.004)
            ->map(fn ($a) => self::insight('negative:' . $a->code, 'bad', $a->name . ' is below zero',
                'The app shows ' . ($a->currency === 'USD' ? '$' : '₱') . number_format((float) $balances[$a->code], 2)
                    . '. An entry is probably missing: run a bank check.', '/master/balance'))
            ->values()->all();

        $stale = $visible->filter(fn ($a) => ! $a->checked_at
            || $a->checked_at->format('Y-m-d') < $today->subDays(self::CHECK_EVERY_DAYS)->format('Y-m-d'));
        if ($stale->isNotEmpty()) {
            $out[] = self::insight('check_wallets', 'info',
                'Check ' . $stale->pluck('name')->implode(', ') . ' against the bank',
                'Not checked in the last ' . self::CHECK_EVERY_DAYS . ' days. Use Check on each account in Balance: it fixes any difference in one click.', '/master/balance');
        }

        return $out;
    }

    /** Website leads nobody has answered yet (when the website is connected). */
    /** Servers you've posted in this long with no visitors count as not working (newer ones get time) */
    public const DISCORD_TRIAL_DAYS = 14;

    /**
     * Which Discord servers bring buyers (their posts link to the website with ?from=): the best
     * ones over the last 30 days, and any you've posted in for 2 weeks that brought nobody.
     */
    private static function discordServers(CarbonImmutable $today): ?array
    {
        if (! ListingAnnouncer::configured()) {
            return null;
        }
        $reach = DiscordPostLog::reachBySource();
        if ($reach === null) {
            return null; // website stats not connected
        }
        // When each server first got a post that went through
        $firstPost = DiscordPost::where('ok', true)->whereNotNull('channel_key')
            ->selectRaw('channel_key, min(created_at) as at')->groupBy('channel_key')->pluck('at', 'channel_key');
        $names = ListingAnnouncer::sourceNames();

        $servers = collect(ListingAnnouncer::webhooks())->map(function ($url) use ($reach, $firstPost, $names, $today) {
            $key  = ListingAnnouncer::channelKey($url);
            $tag  = ListingAnnouncer::sourceTag($key);
            $r    = $reach[$tag] ?? ['visitors_30' => 0, 'requests_30' => 0];
            $days = isset($firstPost[$key]) ? (int) CarbonImmutable::parse($firstPost[$key])->diffInDays($today->utc()) : 0;

            return ['name' => $names[$tag], 'visitors' => $r['visitors_30'], 'requests' => $r['requests_30'], 'days' => $days];
        });

        $plural = fn (int $n, string $word) => $n . ' ' . $word . ($n === 1 ? '' : 's');
        $dead = $servers->filter(fn ($s) => $s['visitors'] === 0 && $s['days'] >= self::DISCORD_TRIAL_DAYS)->pluck('name');
        $best = $servers->filter(fn ($s) => $s['visitors'] > 0)
            ->sortBy([['requests', 'desc'], ['visitors', 'desc']])->take(3)
            ->map(fn ($s) => "{$s['name']}: {$plural($s['visitors'], 'visitor')}, {$plural($s['requests'], 'request')}")->join('; ');

        if ($dead->isNotEmpty()) {
            $which = $dead->count() === 1 ? $dead->first() . ' brought' : $dead->join(', ', ' and ') . ' brought';

            return self::insight('discord', 'warn', "{$which} nobody to the website in 30 days",
                'Its posts got no clicks in that time. Set it to Manual only, or drop it and post where buyers are.'
                . ($best !== '' ? " Best last 30 days: {$best}." : ''),
                '/business/discord');
        }
        if ($best === '') {
            return null; // nothing tracked yet
        }

        return self::insight('discord', 'info', 'Your best Discord servers', "Last 30 days: {$best}.", '/business/discord');
    }

    private static function waitingLeads(): ?array
    {
        if (! WebsiteStats::configured()) {
            return null;
        }
        try {
            $waiting = WebsiteStats::fetch()['leads_new'] ?? null;
        } catch (\RuntimeException) {
            return null;
        }
        $count = (int) ($waiting['count'] ?? 0);
        if ($count === 0) {
            return null;
        }
        $hours = isset($waiting['oldest']) ? (int) floor((now()->getTimestampMs() - (int) $waiting['oldest']) / 3_600_000) : 0;

        return self::insight('leads', $hours >= 24 ? 'bad' : 'warn',
            $count . ' website lead' . ($count === 1 ? '' : 's') . ' waiting for a reply',
            ($hours >= 24 ? "The oldest has waited {$hours} hours. " : '') . 'Buyers and sellers go elsewhere fast: answer them, then mark them in Leads.',
            '/business/leads');
    }

    /** Off-site backup (if set up) that hasn't succeeded in 2 days: your records exist only on this PC. */
    private static function offsiteBackup(CarbonImmutable $today): ?array
    {
        // Not set up at all: say so (once a week), rather than staying quiet about the biggest risk
        if (! BackupOffsite::configured()) {
            return self::insight('backup', 'warn', 'Off-site backup isn\'t set up',
                'Your records exist only on this PC: if its drive fails, they\'re gone. Point BACKUP_FOLDER at a Google Drive folder (free, about 10 minutes): see docs/BACKUP.md.');
        }
        $last = Cache::get(BackupOffsite::LAST_SUCCESS);
        $days = $last ? (int) CarbonImmutable::parse($last)->diffInDays($today->utc()) : null;
        if ($days === null || $days >= 2) {
            return self::insight('backup', 'bad',
                $days === null ? 'Off-site backup has never run' : "Off-site backup last worked {$days} days ago",
                'Your records are only on this PC until it works again. Run php artisan backup:offsite: it says what\'s wrong (often Google Drive not running or signed out).');
        }

        // The weekly copy of uploaded files (screenshots, profile pictures) to the Drive folder
        if (BackupFolder::configured()) {
            $files = Cache::get(BackupFiles::LAST_SUCCESS);
            $fileDays = $files ? (int) CarbonImmutable::parse($files)->diffInDays($today->utc()) : null;
            if ($fileDays === null || $fileDays > 9) {
                return self::insight('backup', 'warn',
                    $fileDays === null ? 'Your screenshots haven\'t been backed up yet' : "Screenshots last backed up {$fileDays} days ago",
                    'Account screenshots and profile pictures aren\'t in the database backup. Run php artisan backup:files to copy them to the Drive folder now.');
            }
        }

        return null;
    }

    /** The monthly restore check failed, or hasn't run in over 40 days: the backups may not be usable. */
    private static function backupRestore(CarbonImmutable $today): ?array
    {
        // A failed check matters whether it checked R2 or this PC's own exports
        $last = Cache::get(RestoreCheck::LAST_RESULT);
        if ($last && ! $last['ok']) {
            return self::insight('backup-restore', 'bad', 'The last backup check failed',
                ($last['problems'][0] ?? 'The newest backup could not be restored.') . ' Run php artisan backup:verify to try again.');
        }
        // With nothing off-site, the "set it up" warning already covers it
        if (! BackupOffsite::configured()) {
            return null;
        }
        $days = $last ? (int) CarbonImmutable::parse($last['checked_at'])->diffInDays($today->utc()) : null;
        if ($days !== null && $days <= 40) {
            return null;
        }

        return self::insight('backup-restore', 'warn',
            $days === null ? 'Your backups have never been test-restored' : "Backups last test-restored {$days} days ago",
            'Run php artisan backup:verify: it restores the newest backup into a scratch database and checks it.');
    }

    private static function stash(): ?array
    {
        $gold = (float) Gold::sum('amount');
        if ($gold < 1_000_000) {
            return null;
        }
        $rate  = PriceGuide::gold()['sell_rate'];
        $php   = BusinessTransaction::where('type', 'gold')->whereNotNull('php_rate')->latest('date')->value('php_rate');
        $value = $rate && $php ? $gold / 1_000_000 * $rate * (float) $php : null;

        return self::insight('stash', 'info', self::gold($gold) . ' in your gold stash',
            $value ? 'About ' . self::peso($value) . ' at your recent sell rate of $' . rtrim(rtrim(number_format($rate, 4), '0'), '.') . '/KK.' : 'Gold waiting to be sold.', '/rucoy');
    }

    /** 540000000 → "540KK", 1800000000 → "1.8KKK" (how gold is quoted in trade chats). */
    private static function gold(float $g): string
    {
        return $g >= 1_000_000_000
            ? rtrim(rtrim(number_format($g / 1_000_000_000, 2), '0'), '.') . 'KKK'
            : rtrim(rtrim(number_format($g / 1_000_000, 1), '0'), '.') . 'KK';
    }
}
