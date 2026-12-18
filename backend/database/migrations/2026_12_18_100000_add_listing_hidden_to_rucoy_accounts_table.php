<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Hide an account from the for-sale listings: left out of the Listing Kit image, caption, Discord
 * posts and the website publish until it's shown again.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('rucoy_accounts', function (Blueprint $table) {
            $table->boolean('listing_hidden')->default(false)->after('show_price')->index();
        });
    }

    public function down(): void
    {
        Schema::table('rucoy_accounts', function (Blueprint $table) {
            $table->dropIndex(['listing_hidden']);
            $table->dropColumn('listing_hidden');
        });
    }
};
