<?php

namespace App\Console\Commands;

use App\Services\RecurringInvoiceService;
use Carbon\Carbon;
use Illuminate\Console\Command;

class ProcessRecurringBillingCommand extends Command
{
    protected $signature = 'rentals:process-billing {--as-of= : Optional ISO date override for simulation/testing}';

    protected $description = 'Terbitkan invoice bulanan otomatis untuk kontrak tahunan dan tandai invoice jatuh tempo sebagai overdue.';

    public function handle(): int
    {
        $asOfOption = $this->option('as-of');
        $asOf = $asOfOption ? Carbon::parse($asOfOption) : now();

        $summary = RecurringInvoiceService::processScheduledBilling($asOf);

        $this->info(sprintf(
            'Billing check (%s): %d kontrak diproses, %d invoice diterbitkan, %d invoice ditandai overdue.',
            $asOf->toDateTimeString(),
            $summary['rentals_processed'],
            $summary['invoices_issued'],
            $summary['overdue_marked'],
        ));

        return self::SUCCESS;
    }
}
