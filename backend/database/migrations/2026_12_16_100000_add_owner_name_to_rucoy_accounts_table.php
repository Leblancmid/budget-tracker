<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Whose account it is: null is yours; a name means you're selling it for a friend (consignment),
 * so its profit is left out of your totals.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rucoy_accounts', function (Blueprint $table) {
            $table->string('owner_name', 100)->nullable()->after('email')->index();
        });
    }

    public function down(): void
    {
        Schema::table('rucoy_accounts', function (Blueprint $table) {
            $table->dropIndex(['owner_name']);
            $table->dropColumn('owner_name');
        });
    }
};
