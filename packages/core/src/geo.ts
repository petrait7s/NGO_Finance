/**
 * Offline Bangladesh administrative dataset (division → district → upazila → union).
 * All 8 divisions and 64 districts are included. Upazilas are included for the districts used by the demo
 * organization; unions for a subset. The structure is open – a full BBS dataset can be merged at runtime with
 * `registerGeo()` (used by Settings → Import), and forms fall back to free text where a list is not available.
 */
export interface District { name: string; bn: string; division: string; upazilas?: Record<string, string[]> }

export const DIVISIONS: Record<string, string> = {
  Dhaka: 'ঢাকা', Chattogram: 'চট্টগ্রাম', Rajshahi: 'রাজশাহী', Khulna: 'খুলনা', Barishal: 'বরিশাল', Sylhet: 'সিলেট', Rangpur: 'রংপুর', Mymensingh: 'ময়মনসিংহ',
};

const D = (name: string, bn: string, division: string, upazilas?: Record<string, string[]>): District => ({ name, bn, division, upazilas });

export const DISTRICTS: District[] = [
  D('Dhaka', 'ঢাকা', 'Dhaka'), D('Faridpur', 'ফরিদপুর', 'Dhaka', { 'Faridpur Sadar': [], Alfadanga: [], Bhanga: [], Boalmari: [], Charbhadrasan: [], Madhukhali: [], Nagarkanda: [], Sadarpur: [], Saltha: [] }),
  D('Gazipur', 'গাজীপুর', 'Dhaka', {
    'Gazipur Sadar': [], Kaliakair: ['Atabaha', 'Boali', 'Chapair', 'Dhaljora', 'Fulbaria', 'Madhyapara', 'Mouchak', 'Sreefaltali', 'Sutrapur'],
    Kaliganj: [], Kapasia: [], Sreepur: ['Barmi', 'Gazipur', 'Gosinga', 'Kaoraid', 'Maona', 'Prahladpur', 'Rajabari', 'Telihati'],
  }),
  D('Gopalganj', 'গোপালগঞ্জ', 'Dhaka'), D('Kishoreganj', 'কিশোরগঞ্জ', 'Dhaka'), D('Madaripur', 'মাদারীপুর', 'Dhaka'), D('Manikganj', 'মানিকগঞ্জ', 'Dhaka'),
  D('Munshiganj', 'মুন্সীগঞ্জ', 'Dhaka'), D('Narayanganj', 'নারায়ণগঞ্জ', 'Dhaka'), D('Narsingdi', 'নরসিংদী', 'Dhaka'), D('Rajbari', 'রাজবাড়ী', 'Dhaka'),
  D('Shariatpur', 'শরীয়তপুর', 'Dhaka'),
  D('Tangail', 'টাঙ্গাইল', 'Dhaka', {
    'Tangail Sadar': [], Basail: [], Bhuapur: [], Delduar: ['Atia', 'Deuli', 'Dubail', 'Elasin', 'Fazilhati', 'Lauhati', 'Pathrail'], Ghatail: [], Gopalpur: [],
    Kalihati: [], Madhupur: [], Mirzapur: ['Ajgana', 'Anaitara', 'Bahuria', 'Banail', 'Banshtail', 'Bhatgram', 'Fatehpur', 'Gorai', 'Jamurki', 'Latifpur', 'Mahera', 'Tarafpur', 'Warshi'],
    Nagarpur: [], Sakhipur: [], Dhanbari: [],
  }),
  D('Bandarban', 'বান্দরবান', 'Chattogram'), D('Brahmanbaria', 'ব্রাহ্মণবাড়িয়া', 'Chattogram'), D('Chandpur', 'চাঁদপুর', 'Chattogram'), D('Chattogram', 'চট্টগ্রাম', 'Chattogram'),
  D('Cumilla', 'কুমিল্লা', 'Chattogram', { 'Cumilla Sadar': [], Barura: [], Brahmanpara: [], Burichang: [], Chandina: [], Chauddagram: [], Daudkandi: [], Debidwar: [], Homna: [], Laksam: [], Muradnagar: [], Nangalkot: [] }),
  D("Cox's Bazar", 'কক্সবাজার', 'Chattogram'), D('Feni', 'ফেনী', 'Chattogram'), D('Khagrachhari', 'খাগড়াছড়ি', 'Chattogram'), D('Lakshmipur', 'লক্ষ্মীপুর', 'Chattogram'),
  D('Noakhali', 'নোয়াখালী', 'Chattogram', { 'Noakhali Sadar': [], Begumganj: [], Chatkhil: [], Companiganj: [], Hatiya: [], Senbagh: [], Sonaimuri: [], Subarnachar: [], Kabirhat: [] }),
  D('Rangamati', 'রাঙ্গামাটি', 'Chattogram'),
  D('Bogura', 'বগুড়া', 'Rajshahi', { 'Bogura Sadar': [], Sherpur: [], Shibganj: [], Gabtali: [], Dhunat: [], Sariakandi: [], Kahaloo: [], Nandigram: [], Adamdighi: [], Dupchanchia: [], Sonatala: [], Shajahanpur: [] }),
  D('Joypurhat', 'জয়পুরহাট', 'Rajshahi'), D('Naogaon', 'নওগাঁ', 'Rajshahi'), D('Natore', 'নাটোর', 'Rajshahi'), D('Chapainawabganj', 'চাঁপাইনবাবগঞ্জ', 'Rajshahi'),
  D('Pabna', 'পাবনা', 'Rajshahi'), D('Rajshahi', 'রাজশাহী', 'Rajshahi'),
  D('Sirajganj', 'সিরাজগঞ্জ', 'Rajshahi', { 'Sirajganj Sadar': [], Belkuchi: [], Chauhali: [], Kamarkhanda: [], Kazipur: [], Raiganj: [], Shahjadpur: [], Tarash: [], Ullahpara: [] }),
  D('Bagerhat', 'বাগেরহাট', 'Khulna'), D('Chuadanga', 'চুয়াডাঙ্গা', 'Khulna'),
  D('Jashore', 'যশোর', 'Khulna', { 'Jashore Sadar': [], Abhaynagar: [], Bagherpara: [], Chaugachha: [], Jhikargachha: [], Keshabpur: [], Manirampur: [], Sharsha: [] }),
  D('Jhenaidah', 'ঝিনাইদহ', 'Khulna'), D('Khulna', 'খুলনা', 'Khulna'),
  D('Kushtia', 'কুষ্টিয়া', 'Khulna', { 'Kushtia Sadar': [], Bheramara: [], Daulatpur: [], Khoksa: [], Kumarkhali: [], Mirpur: [] }),
  D('Magura', 'মাগুরা', 'Khulna'), D('Meherpur', 'মেহেরপুর', 'Khulna'), D('Narail', 'নড়াইল', 'Khulna'), D('Satkhira', 'সাতক্ষীরা', 'Khulna'),
  D('Barguna', 'বরগুনা', 'Barishal'), D('Barishal', 'বরিশাল', 'Barishal'), D('Bhola', 'ভোলা', 'Barishal'), D('Jhalokati', 'ঝালকাঠি', 'Barishal'),
  D('Patuakhali', 'পটুয়াখালী', 'Barishal'), D('Pirojpur', 'পিরোজপুর', 'Barishal'),
  D('Habiganj', 'হবিগঞ্জ', 'Sylhet'), D('Moulvibazar', 'মৌলভীবাজার', 'Sylhet'), D('Sunamganj', 'সুনামগঞ্জ', 'Sylhet'), D('Sylhet', 'সিলেট', 'Sylhet'),
  D('Dinajpur', 'দিনাজপুর', 'Rangpur'), D('Gaibandha', 'গাইবান্ধা', 'Rangpur'), D('Kurigram', 'কুড়িগ্রাম', 'Rangpur'), D('Lalmonirhat', 'লালমনিরহাট', 'Rangpur'),
  D('Nilphamari', 'নীলফামারী', 'Rangpur'), D('Panchagarh', 'পঞ্চগড়', 'Rangpur'),
  D('Rangpur', 'রংপুর', 'Rangpur', { 'Rangpur Sadar': [], Badarganj: [], Gangachara: [], Kaunia: [], Mithapukur: [], Pirgachha: [], Pirganj: [], Taraganj: [] }),
  D('Thakurgaon', 'ঠাকুরগাঁও', 'Rangpur'),
  D('Jamalpur', 'জামালপুর', 'Mymensingh', { 'Jamalpur Sadar': [], Bakshiganj: [], Dewanganj: [], Islampur: [], Madarganj: [], Melandaha: [], Sarishabari: [] }),
  D('Mymensingh', 'ময়মনসিংহ', 'Mymensingh', { 'Mymensingh Sadar': [], Bhaluka: [], Trishal: [], Muktagachha: [], Phulpur: [], Gaffargaon: [], Fulbaria: [], Ishwarganj: [], Nandail: [], Gauripur: [], Haluaghat: [], Dhobaura: [], 'Tara Khanda': [] }),
  D('Netrokona', 'নেত্রকোণা', 'Mymensingh'), D('Sherpur', 'শেরপুর', 'Mymensingh'),
];

export function registerGeo(extra: District[]) {
  for (const d of extra) {
    const cur = DISTRICTS.find((x) => x.name === d.name);
    if (!cur) DISTRICTS.push(d);
    else cur.upazilas = { ...(cur.upazilas ?? {}), ...(d.upazilas ?? {}) };
  }
}
export const districtNames = () => DISTRICTS.map((d) => d.name).sort();
export const upazilasOf = (district: string) => Object.keys(DISTRICTS.find((d) => d.name === district)?.upazilas ?? {}).sort();
export const unionsOf = (district: string, upazila: string) => DISTRICTS.find((d) => d.name === district)?.upazilas?.[upazila] ?? [];
export const divisionOf = (district: string) => DISTRICTS.find((d) => d.name === district)?.division ?? '';
export const districtBn = (district: string) => DISTRICTS.find((d) => d.name === district)?.bn ?? district;
