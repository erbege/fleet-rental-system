<?php

namespace App\Models;

use Illuminate\Support\Facades\Cache;
use Laravel\Sanctum\PersonalAccessToken as SanctumPersonalAccessToken;

class PersonalAccessToken extends SanctumPersonalAccessToken
{
    protected $table = 'personal_access_tokens';

    /**
     * Find token by bearer string, eager-loading tokenable + roles to minimize remote DB RTTs,
     * and caching briefly in non-test environments.
     */
    public static function findToken($token): ?static
    {
        if (app()->runningUnitTests() || ! str_contains((string) $token, '|')) {
            return static::queryWithRelations($token);
        }

        [$id, $plainText] = explode('|', $token, 2);
        if (! ctype_digit($id) || $plainText === '') {
            return null;
        }

        $cacheKey = 'sanctum_pat_' . $id . '_' . hash('sha256', $plainText);

        if (Cache::has("sanctum_revoked_{$id}")) {
            return null;
        }

        /** @var ?static $cached */
        $cached = Cache::get($cacheKey);
        if ($cached instanceof static) {
            return $cached;
        }

        $instance = static::queryWithRelations($token);
        if ($instance && $instance->tokenable) {
            Cache::put($cacheKey, $instance, now()->addSeconds(300));
        }

        return $instance;
    }

    /**
     * Invalidate all cached tokens belonging to a user (e.g., on role change or password reset).
     */
    public static function revokeCacheForUser(int $userId): void
    {
        $ids = static::where('tokenable_id', $userId)->pluck('id');
        foreach ($ids as $id) {
            Cache::put("sanctum_revoked_{$id}", true, now()->addSeconds(310));
        }
    }

    protected static function queryWithRelations(string $token): ?static
    {
        if (! str_contains($token, '|')) {
            return static::with('tokenable.roles')->where('token', hash('sha256', $token))->first();
        }

        [$id, $tokenPart] = explode('|', $token, 2);
        $instance = static::with('tokenable.roles')->find($id);

        if (! $instance) {
            return null;
        }

        return hash_equals($instance->token, hash('sha256', $tokenPart)) ? $instance : null;
    }

    /**
     * Throttle noisy last_used_at DB updates to once every 5 minutes so remote Postgres
     * round-trips aren't wasted on every read/polling request.
     */
    public function save(array $options = []): bool
    {
        if (
            $this->exists
            && $this->isDirty('last_used_at')
            && count($this->getDirty()) === 1
            && ! app()->runningUnitTests()
        ) {
            $original = $this->getOriginal('last_used_at');
            if ($original && now()->diffInSeconds($original) < 300) {
                return true;
            }
        }

        return parent::save($options);
    }

    public function delete(): ?bool
    {
        if ($this->id) {
            Cache::put("sanctum_revoked_{$this->id}", true, now()->addSeconds(310));
        }

        return parent::delete();
    }
}
