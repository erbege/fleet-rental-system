<?php

use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('fleet.live', function ($user) {
    return $user !== null;
});
