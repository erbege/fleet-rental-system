<?php

namespace App\Services;

class DataMasker
{
    public static function maskPhone(string $phone): string
    {
        $clean = preg_replace('/\s+/', '', $phone) ?? $phone;
        $len = strlen($clean);
        if ($len <= 6) {
            return str_repeat('*', $len);
        }

        return substr($clean, 0, 4) . str_repeat('*', $len - 7) . substr($clean, -3);
    }

    public static function maskIdentity(string $identity): string
    {
        $len = strlen($identity);
        if ($len <= 6) {
            return str_repeat('*', $len);
        }

        return substr($identity, 0, 4) . str_repeat('*', $len - 8) . substr($identity, -4);
    }
}
