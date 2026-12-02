<?php

namespace Tests\Feature;

use App\Models\HR\Employee;
use App\Models\HR\Position;
use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Сувилагчийн урамшуулал — нэмэлт сувилагчийн үүрэг (extra_portals-д 'nurse').
 *
 * Ресепшн албан тушаалтай боловч хажуугаар сувилагч хийдэг ажилтан
 * өөрийн сувилагчийн урамшууллыг харж, HR түүнд урамшуулал бодож чаддаг байх ёстой.
 */
class NurseBonusExtraRoleTest extends TestCase
{
    use RefreshDatabase;

    private function employee(string $positionName, string $email, array $extras = [], string $portal = 'reception'): array
    {
        $role = Role::firstOrCreate(['name' => 'employee']);
        $user = User::factory()->create(['role_id' => $role->id, 'email' => $email]);
        $position = Position::firstOrCreate(['name' => $positionName], ['portal' => $portal]);

        $employee = Employee::create([
            'user_id' => $user->id,
            'last_name' => 'Дорж',
            'first_name' => $email,
            'register_number' => 'УК'.random_int(10000000, 99999999),
            'email' => $email,
            'phone' => '99110000',
            'position_id' => $position->id,
            'status' => 'active',
            'extra_portals' => $extras,
        ]);

        return [$user, $employee];
    }

    public function test_is_nurse_covers_primary_and_extra_role(): void
    {
        [, $nurse] = $this->employee('Сувилагч', 'nurse@example.com', [], 'staff');
        [, $hybrid] = $this->employee('Ресепшн', 'hybrid@example.com', ['nurse']);
        [, $reception] = $this->employee('Ресепшн', 'reception@example.com');
        [, $sterile] = $this->employee('Ариутгалын сувилагч', 'sterile@example.com', [], 'staff');

        $this->assertTrue($nurse->isNurse());
        $this->assertTrue($hybrid->isNurse());
        $this->assertFalse($reception->isNurse());
        $this->assertFalse($sterile->isNurse());
    }

    public function test_reception_with_extra_nurse_role_can_open_nurse_bonus(): void
    {
        [$user] = $this->employee('Ресепшн', 'hybrid@example.com', ['nurse']);

        $this->actingAs($user)->get('/my/nurse-bonus')->assertOk();
    }

    public function test_plain_reception_is_redirected_from_nurse_bonus(): void
    {
        [$user] = $this->employee('Ресепшн', 'reception@example.com');

        $this->actingAs($user)->get('/my/nurse-bonus')->assertRedirect(route('portal.select'));
    }

    public function test_hr_nurse_list_includes_extra_nurse_role(): void
    {
        [$hr] = $this->employee('Хүний нөөц', 'hr@example.com', [], 'hr');
        [, $nurse] = $this->employee('Сувилагч', 'nurse@example.com', [], 'staff');
        [, $hybrid] = $this->employee('Ресепшн', 'hybrid@example.com', ['nurse']);
        [, $reception] = $this->employee('Ресепшн', 'reception@example.com');

        $this->actingAs($hr)->get('/hr/nurse-bonus')
            ->assertOk()
            ->assertInertia(function (Assert $page) use ($nurse, $hybrid, $reception) {
                $ids = collect($page->toArray()['props']['nurses'])->pluck('id');
                $this->assertTrue($ids->contains($nurse->id));
                $this->assertTrue($ids->contains($hybrid->id));
                $this->assertFalse($ids->contains($reception->id));
            });
    }
}
