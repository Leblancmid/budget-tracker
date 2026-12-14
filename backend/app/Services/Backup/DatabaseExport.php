<?php

namespace App\Services\Backup;

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\File;

/**
 * A fresh SQL export of the live database, made by the db:export command (mysqldump) and written to
 * storage/app/backups. Used by the admins' "download database" button.
 */
class DatabaseExport
{
    /** Export now; the newest .sql file's path, or null when the export failed. */
    public function fresh(): ?string
    {
        if (Artisan::call('db:export') !== 0) {
            return null;
        }

        $file = collect(File::files(storage_path('app/backups')))
            ->filter(fn ($f) => str_ends_with($f->getFilename(), '.sql'))
            ->sortByDesc(fn ($f) => $f->getMTime())
            ->first();

        return $file?->getPathname();
    }
}
