<?php

namespace App\Http\Requests\Rucoy;

use App\Http\Requests\Rucoy\Concerns\ValidatesListing;
use Illuminate\Foundation\Http\FormRequest;

class StoreRucoyAccountRequest extends FormRequest
{
    use ValidatesListing;

    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'description' => ['required', 'string', 'max:255'],
            'email'       => ['required', 'string', 'max:255'],
            // Blank = yours; a name = you're selling it for a friend
            'owner_name'  => ['nullable', 'string', 'max:100'],
            'avatar'      => ['nullable', 'image', 'mimes:jpeg,png,jpg,gif,webp', 'max:2048'],
            'price'          => ['nullable', 'numeric', 'min:0'],
            'cost'           => ['nullable', 'numeric', 'min:0'],
            'payment_status' => ['nullable', 'in:not_paid,partially_paid,fully_paid'],
            'payment_date'   => ['nullable', 'date'],
            ...$this->listingRules(),
        ];
    }
}
