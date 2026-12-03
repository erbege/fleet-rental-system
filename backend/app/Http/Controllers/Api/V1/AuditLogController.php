<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'channel' => ['nullable', 'string', 'max:60'],
            'event' => ['nullable', 'string', 'max:80'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
            'per_page' => ['nullable', 'integer', 'min:5', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $perPage = (int) ($validated['per_page'] ?? 20);
        $likeOp = DB::getDriverName() === 'pgsql' ? 'ilike' : 'like';

        $query = DB::table('activity_log as a')
            ->leftJoin('users as u', function ($join) {
                $join->on('u.id', '=', 'a.causer_id')
                    ->where('a.causer_type', '=', User::class);
            })
            ->select([
                'a.id',
                'a.log_name',
                'a.description',
                'a.subject_type',
                'a.event',
                'a.subject_id',
                'a.causer_type',
                'a.causer_id',
                'a.properties',
                'a.batch_uuid',
                'a.created_at',
                'a.updated_at',
                'u.id as causer_user_id',
                'u.name as causer_user_name',
                'u.email as causer_user_email',
            ]);

        $channel = trim((string) ($validated['channel'] ?? ''));
        if ($channel !== '' && $channel !== 'all') {
            $query->where('a.log_name', $channel);
        }

        $event = trim((string) ($validated['event'] ?? ''));
        if ($event !== '' && $event !== 'all') {
            $query->where('a.event', $event);
        }

        if (! empty($validated['date_from'])) {
            $query->whereDate('a.created_at', '>=', $validated['date_from']);
        }
        if (! empty($validated['date_to'])) {
            $query->whereDate('a.created_at', '<=', $validated['date_to']);
        }

        $search = trim((string) ($validated['q'] ?? ''));
        if ($search !== '') {
            $pattern = '%' . addcslashes($search, '%_\\') . '%';
            $query->where(function ($sub) use ($likeOp, $pattern) {
                $sub->where('a.description', $likeOp, $pattern)
                    ->orWhere('a.event', $likeOp, $pattern)
                    ->orWhere('a.log_name', $likeOp, $pattern)
                    ->orWhere('u.name', $likeOp, $pattern)
                    ->orWhere('u.email', $likeOp, $pattern);
            });
        }

        $paginator = $query
            ->orderByDesc('a.created_at')
            ->orderByDesc('a.id')
            ->paginate($perPage);

        $rows = $paginator->getCollection()->map(function (object $r) {
            return [
                'id' => (int) $r->id,
                'log_name' => $r->log_name,
                'description' => $r->description,
                'subject_type' => $r->subject_type,
                'event' => $r->event,
                'subject_id' => $r->subject_id !== null ? (int) $r->subject_id : null,
                'causer_type' => $r->causer_type,
                'causer_id' => $r->causer_id !== null ? (int) $r->causer_id : null,
                'properties' => is_string($r->properties)
                    ? (json_decode($r->properties, true) ?? [])
                    : ($r->properties ?? []),
                'batch_uuid' => $r->batch_uuid,
                'created_at' => $r->created_at ? Carbon::parse($r->created_at)->toIso8601String() : null,
                'updated_at' => $r->updated_at ? Carbon::parse($r->updated_at)->toIso8601String() : null,
                'causer' => $r->causer_user_id !== null
                    ? [
                        'id' => (int) $r->causer_user_id,
                        'name' => $r->causer_user_name,
                        'email' => $r->causer_user_email,
                    ]
                    : null,
            ];
        })->values();

        $channels = DB::table('activity_log')
            ->select('log_name')
            ->distinct()
            ->orderBy('log_name')
            ->pluck('log_name')
            ->values();

        return response()->json([
            'data' => $rows,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'from' => $paginator->firstItem(),
                'to' => $paginator->lastItem(),
            ],
            'channels' => $channels,
        ]);
    }
}
