import fs from 'fs';
import path from 'path';

export interface KitEntry {
    kitNo: string;
    last4: string;
    loadAmt: number;
    status: 'new' | 'loaded' | 'used';
}

const KITS_JSON_PATH = path.join(__dirname, '../constants/iob/kits.json');

export class InstakitKitsManager {

    /**
     * Read all kits from kits.json
     */
    static readAll(): KitEntry[] {
        try {
            const raw = fs.readFileSync(KITS_JSON_PATH, 'utf-8');
            return JSON.parse(raw) as KitEntry[];
        } catch {
            console.warn('[KitsManager] kits.json not found or invalid — returning empty array');
            return [];
        }
    }

    /**
     * Write all kits back to kits.json
     */
    private static writeAll(kits: KitEntry[]): void {
        fs.writeFileSync(KITS_JSON_PATH, JSON.stringify(kits, null, 2), 'utf-8');
    }

    /**
     * Get all kits with status === "new"
     */
    static getNewKits(): KitEntry[] {
        return this.readAll().filter(k => k.status === 'new');
    }

    /**
     * Append new kits to kits.json — deduplicates by kitNo
     */
    static appendKits(newKits: Omit<KitEntry, 'loadAmt' | 'status'>[]): void {
        const existing = this.readAll();
        const existingKitNos = new Set(existing.map(k => k.kitNo));
        const toAdd: KitEntry[] = newKits
            .filter(k => !existingKitNos.has(k.kitNo))
            .map(k => ({ ...k, loadAmt: 0, status: 'new' }));

        if (toAdd.length === 0) {
            console.log('[KitsManager] All kits already exist in kits.json — skipping append');
            return;
        }

        this.writeAll([...existing, ...toAdd]);
        console.log(`[KitsManager] Appended ${toAdd.length} new kits to kits.json`);
    }

    /**
     * Update loadAmt for a set of kitNos after successful bulk load.
     * Status stays "new" until portal automation marks them as "used".
     */
    static updateKitsAfterLoad(kitNos: string[], loadAmt: number): void {
        const kits = this.readAll();
        const kitNoSet = new Set(kitNos);
        let updated = 0;
        const result = kits.map(k => {
            if (kitNoSet.has(k.kitNo)) {
                updated++;
                return { ...k, loadAmt };
            }
            return k;
        });
        this.writeAll(result);
        console.log(`[KitsManager] Updated loadAmt=${loadAmt} for ${updated} kits`);
    }

    /**
     * Mark kits as "used" — called by future portal automation when a kit is consumed
     */
    static markKitsAsUsed(kitNos: string[]): void {
        const kits = this.readAll();
        const kitNoSet = new Set(kitNos);
        let updated = 0;
        const result = kits.map(k => {
            if (kitNoSet.has(k.kitNo)) {
                updated++;
                return { ...k, status: 'used' as const };
            }
            return k;
        });
        this.writeAll(result);
        console.log(`[KitsManager] Marked ${updated} kits as "used"`);
    }
}
