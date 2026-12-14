<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Services\Backup\DatabaseExport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Admins only: download a fresh SQL dump of the whole database (the same export the daily backup
 * uses). Keep the file private: it holds every record, including password hashes.
 */
class DatabaseBackupController extends Controller
{
    public function download(DatabaseExport $export): JsonResponse|BinaryFileResponse
    {
        $path = $export->fresh();
        if ($path === null) {
            return response()->json([
                'message' => 'The database export failed. Check that mysqldump is available on this server.',
            ], 500);
        }

        ActivityLog::note('access', 'backup', 'Downloaded a copy of the database');

        // Named the way people expect (budget_tracker.sql), and not kept on the server afterwards
        $filename = config('database.connections.mysql.database') . '.sql';

        return response()->download($path, $filename, [
            'Content-Type'  => 'application/sql',
            'Cache-Control' => 'no-store, private',
        ])->deleteFileAfterSend(true);
    }
}
