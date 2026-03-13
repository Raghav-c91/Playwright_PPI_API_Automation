/**
 * Shared helper that provisions a fresh instakit kit and saves it to defaults.json.
 *
 * Steps:
 *   1. Fetch existing addresses → reuse first, or create one
 *   2. Place an instakit inventory request
 *   3. Poll until APPROVED (up to maxAttempts × delayMs)
 *   4. Pick the first CREATED kit and persist DEFAULT_KIT_NUMBER + DEFAULT_KIT_LAST4
 *
 * Returns the kit { kitNumber, last4digits } that was saved.
 * Throws if any step fails or the inventory never reaches APPROVED.
 */
import { APIRequestContext } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { PhonePeBusinessApi } from '../../../../apis/phonePeBusinessApi';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    buildAddressPayload,
    buildInventoryPayload,
    extractAddressId,
    extractFirstAddressId,
    extractInventoryId,
    extractAvailableKit,
    isBizResponseSuccess,
} from './payloads';

export interface ProvisionedKit {
    kitNumber: string;
    last4digits: string;
}

export async function provisionFreshKit(
    request: APIRequestContext,
    otpToken: string,
    env: string,
    opts: { maxAttempts?: number; delayMs?: number } = {},
): Promise<ProvisionedKit> {
    const { maxAttempts = 20, delayMs = 5000 } = opts;

    const defaults = DefaultsManager.getDefaults(env, 'phonepe');
    const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];

    if (!cardProgramId) {
        throw new Error(
            `DEFAULT_CARD_PROGRAM_ID not found in phonepe defaults.json for env "${env}". ` +
            `Run tests/api/phonepe/orgs/orgs.spec.ts first.`,
        );
    }

    const apiClient = new ApiClient(request);
    const bizApi = new PhonePeBusinessApi(apiClient);

    // ── Step 1: Resolve address ──────────────────────────────────────────────
    let addressId: string;

    const addrListResponse = await bizApi.listAddresses(otpToken, { page: 1, perPage: 25 });
    const addrListBody = await addrListResponse.json().catch(() => ({}));
    const existingAddressId = extractFirstAddressId(addrListBody);

    if (existingAddressId) {
        addressId = existingAddressId;
        console.log(`[instakitProvisioner] Reusing existing addressId: ${addressId}`);
    } else {
        const addrPayload = buildAddressPayload();
        const addrResponse = await bizApi.addAddress(addrPayload, otpToken);
        const addrBody = await addrResponse.json().catch(() => ({}));

        if (!addrResponse.ok() || !isBizResponseSuccess(addrBody)) {
            throw new Error(
                `[instakitProvisioner] Address creation failed (${addrResponse.status()}): ` +
                JSON.stringify(addrBody),
            );
        }

        const newAddressId = extractAddressId(addrBody);
        if (!newAddressId) {
            throw new Error(`[instakitProvisioner] Could not extract addressId from: ${JSON.stringify(addrBody)}`);
        }
        addressId = newAddressId;
        console.log(`[instakitProvisioner] Created address: ${addressId}`);
    }

    // ── Step 2: Create inventory ──────────────────────────────────────────────
    const invPayload = buildInventoryPayload(cardProgramId, addressId);
    const invResponse = await bizApi.createInventory(invPayload, otpToken);
    const invBody = await invResponse.json().catch(() => ({}));

    if (!invResponse.ok() || !isBizResponseSuccess(invBody)) {
        throw new Error(
            `[instakitProvisioner] Inventory creation failed (${invResponse.status()}): ` +
            JSON.stringify(invBody),
        );
    }

    const inventoryId = extractInventoryId(invBody);
    if (!inventoryId) {
        throw new Error(`[instakitProvisioner] Could not extract inventoryId from: ${JSON.stringify(invBody)}`);
    }
    console.log(`[instakitProvisioner] Inventory created: ${inventoryId}, kits: ${invBody.numberOfKits}`);

    // ── Step 3: Poll until APPROVED ───────────────────────────────────────────
    let approvedBody: any = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const pollResponse = await bizApi.getInventoryById(inventoryId, otpToken);
        const pollBody = await pollResponse.json().catch(() => ({}));

        console.log(`[instakitProvisioner] Poll ${attempt}/${maxAttempts}: inventoryStatus=${pollBody?.inventoryStatus}`);

        if (pollBody?.inventoryStatus === 'APPROVED') {
            approvedBody = pollBody;
            break;
        }

        if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }

    if (!approvedBody) {
        throw new Error(
            `[instakitProvisioner] Inventory ${inventoryId} did not reach APPROVED after ${maxAttempts} attempts. ` +
            `It may need manual approval in the Card91 dashboard.`,
        );
    }

    // ── Step 4: Pick a kit and persist ───────────────────────────────────────
    const kit = extractAvailableKit(approvedBody);
    if (!kit) {
        throw new Error(
            `[instakitProvisioner] No available (CREATED) kit found in approved inventory ${inventoryId}.`,
        );
    }

    DefaultsManager.updateDefaults(env, {
        DEFAULT_KIT_NUMBER: kit.kitNumber,
        DEFAULT_KIT_LAST4: kit.last4digits,
    } as any, 'phonepe');

    console.log(`[instakitProvisioner] Saved kit — kitNumber: ${kit.kitNumber}, last4: ${kit.last4digits}`);
    return kit;
}
