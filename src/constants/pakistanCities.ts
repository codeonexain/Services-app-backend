/** Canonical Pakistan cities for registration, search, and filters. */
export const PAKISTAN_CITIES: readonly string[] = [
  'Abbottabad',
  'Attock',
  'Badin',
  'Bahawalnagar',
  'Bahawalpur',
  'Bannu',
  'Battagram',
  'Burewala',
  'Chakwal',
  'Charsadda',
  'Chiniot',
  'Chishtian',
  'Chitral',
  'Dadu',
  'Daska',
  'Dera Ghazi Khan',
  'Dera Ismail Khan',
  'Faisalabad',
  'Gilgit',
  'Gojra',
  'Gujranwala',
  'Gujrat',
  'Hafizabad',
  'Haripur',
  'Hub',
  'Hyderabad',
  'Islamabad',
  'Jacobabad',
  'Jaranwala',
  'Jhang',
  'Jhelum',
  'Kamoke',
  'Kamalia',
  'Karachi',
  'Kasur',
  'Khanewal',
  'Khairpur',
  'Kohat',
  'Kot Addu',
  'Kotli',
  'Lahore',
  'Larkana',
  'Layyah',
  'Lodhran',
  'Loralai',
  'Mandi Bahauddin',
  'Mansehra',
  'Mardan',
  'Mianwali',
  'Mingora',
  'Mirpur',
  'Mirpur Khas',
  'Multan',
  'Muzaffarabad',
  'Muzaffargarh',
  'Narowal',
  'Nawabshah',
  'Nowshera',
  'Okara',
  'Pakpattan',
  'Pasrur',
  'Peshawar',
  'Quetta',
  'Rahim Yar Khan',
  'Rawalpindi',
  'Sahiwal',
  'Sambrial',
  'Sargodha',
  'Sheikhupura',
  'Shikarpur',
  'Sialkot',
  'Skardu',
  'Sukkur',
  'Swabi',
  'Swat',
  'Taxila',
  'Thatta',
  'Toba Tek Singh',
  'Turbat',
  'Vehari',
  'Wah Cantonment',
  'Wazirabad',
  'Zhob',
];

export function mergeCityLists(...lists: (string | null | undefined)[][]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];

  for (const list of lists) {
    for (const raw of list) {
      const city = raw?.trim();
      if (!city) continue;
      const key = city.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(city);
    }
  }

  return merged.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}
