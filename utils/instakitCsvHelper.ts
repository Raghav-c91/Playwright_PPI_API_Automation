import fs from 'fs';
import path from 'path';
import { KitEntry } from './instakitKitsManager';

const DATA_DIR = path.join(__dirname, '../data');
type CsvKit = Pick<KitEntry, 'kitNo' | 'last4'>;

/**
 * Generate a CSV file for IOB GC Instakit bulk load.
 *
 * Format expected by the API:
 *   LOAD_AMOUNT, LAST_FOUR_DIGIT, KIT_NUMBER
 *   100, 5066, 260002080868
 *
 * @param kits       - Array of kit entries to include
 * @param loadAmount - Load amount to apply to every kit
 * @returns Absolute path of the generated CSV file
 */
export function generateInstakitLoadCsv(kits: CsvKit[], loadAmount: number): string {
    if (kits.length === 0) {
        throw new Error('[CsvHelper] No kits provided — cannot generate CSV');
    }

    const header = 'LOAD_AMOUNT,LAST_FOUR_DIGIT,KIT_NUMBER';
    const rows = kits.map(k => `${loadAmount},${k.last4},${k.kitNo}`);
    const csvContent = [header, ...rows].join('\n');

    // Ensure data directory exists
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `Automation_GC_KIT_load_${timestamp}.csv`;
    const filePath = path.join(DATA_DIR, filename);

    fs.writeFileSync(filePath, csvContent, 'utf-8');
    console.log(`[CsvHelper] Generated CSV: ${filePath} (${kits.length} kits, amount=${loadAmount})`);

    return filePath;
}
