<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class UploadController extends Controller
{
    private const ALLOWED_FOLDERS = ['drivers', 'inspections', 'receipts', 'incidents', 'misc'];

    public function uploadImage(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'file' => ['required', 'file', 'mimes:jpg,jpeg,png,webp,gif', 'max:5120'],
            'folder' => ['nullable', Rule::in(self::ALLOWED_FOLDERS)],
        ]);

        $folder = $validated['folder'] ?? 'misc';
        $storedPath = Storage::disk('public')->putFile("uploads/{$folder}", $request->file('file'));
        $filename = basename($storedPath);

        return response()->json([
            'url' => "/api/v1/uploads/{$folder}/{$filename}",
            'path' => $storedPath,
            'filename' => $filename,
        ], 201);
    }

    public function show(string $folder, string $filename): StreamedResponse
    {
        abort_unless(in_array($folder, self::ALLOWED_FOLDERS, true), 404);
        abort_unless((bool) preg_match('/^[A-Za-z0-9._-]+$/', $filename), 404);

        $path = "uploads/{$folder}/{$filename}";
        abort_unless(Storage::disk('public')->exists($path), 404);

        return Storage::disk('public')->response($path, null, [
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
