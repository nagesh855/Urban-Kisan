/**
 * Fertilizer & plant-care products: starter catalog + matching rules.
 *
 * Shared by the server and the Android app (offline), so suggestions are the same
 * online and offline. The AI never invents product names or prices: it only explains;
 * products come from this catalog, which the admin keeps up to date (prices, photos).
 *
 * Starter prices are APPROXIMATE retail values for the admin to verify. Urea and DAP use
 * the government-fixed MRP per bag.
 */
import type { FertilizerProduct, FertilizerSuggestion, LanguageCode } from './types.ts';

type Seed = Omit<FertilizerProduct, 'id' | 'updatedAt' | 'active'>;

const L = (en: string, te: string, hi: string) => ({ en, te, hi });

const SEED: Seed[] = [
  {
    slug: 'vermicompost',
    name: L('Vermicompost', 'వర్మీ కంపోస్ట్', 'वर्मीकम्पोस्ट'),
    category: 'organic',
    npk: '',
    description: L('Earthworm compost. Feeds plants slowly and makes soil soft and healthy.', 'వానపాముల ఎరువు. మొక్కలకు నెమ్మదిగా పోషణ ఇస్తుంది, మట్టిని మెత్తగా ఆరోగ్యంగా ఉంచుతుంది.', 'केंचुआ खाद। पौधों को धीरे-धीरे पोषण देती है और मिट्टी को नरम व स्वस्थ बनाती है।'),
    usage: L('Mix 1 part with 2 parts soil when potting. Add 1–2 handfuls per pot every 3–4 weeks.', 'కుండీ నింపేటప్పుడు 2 భాగాల మట్టికి 1 భాగం కలపండి. ప్రతి 3–4 వారాలకు కుండీకి 1–2 గుప్పెళ్ళు వేయండి.', 'गमला भरते समय 2 भाग मिट्टी में 1 भाग मिलाएं। हर 3–4 हफ्ते में प्रति गमला 1–2 मुट्ठी डालें।'),
    goodFor: ['all', 'nitrogen', 'soil_health', 'seedling', 'healthy'],
    packSize: '5 kg',
    priceMin: 100,
    priceMax: 200,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'neem-cake',
    name: L('Neem cake (Neem khali)', 'వేప పిండి (వేప చెక్క)', 'नीम खली'),
    category: 'organic',
    npk: '',
    description: L('Organic manure from neem seeds. Feeds soil and keeps root pests and nematodes away.', 'వేప గింజల సేంద్రియ ఎరువు. మట్టికి పోషణ, వేరు పురుగులు మరియు నులిపురుగులను దూరంగా ఉంచుతుంది.', 'नीम बीज की जैविक खाद। मिट्टी को पोषण देती है और जड़ के कीड़ों व सूत्रकृमि को दूर रखती है।'),
    usage: L('Mix 1–2 tablespoons into the soil of each pot once a month.', 'ప్రతి కుండీ మట్టిలో నెలకు ఒకసారి 1–2 చెంచాలు కలపండి.', 'हर गमले की मिट्टी में महीने में एक बार 1–2 चम्मच मिलाएं।'),
    goodFor: ['all', 'soil_health', 'pest', 'root_pest'],
    packSize: '1 kg',
    priceMin: 60,
    priceMax: 120,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'neem-oil',
    name: L('Neem oil spray (Azadirachtin)', 'వేప నూనె (అజాడిరక్టిన్)', 'नीम तेल (एज़ाडिरेक्टिन)'),
    category: 'pest_control',
    npk: '',
    description: L('Natural spray against aphids, whitefly, mealybugs, mites and leaf-eating insects.', 'పేనుబంక, తెల్లదోమ, పిండి నల్లి, నల్లి మరియు ఆకు తినే పురుగులకు సహజ పిచికారీ.', 'माहू, सफेद मक्खी, मिलीबग, माइट और पत्ती खाने वाले कीड़ों के लिए प्राकृतिक स्प्रे।'),
    usage: L('Mix as per the label (usually a few ml per litre with a drop of soap). Spray leaves on both sides in the evening, every 5–7 days.', 'లేబుల్ ప్రకారం కలపండి (సాధారణంగా లీటరుకు కొన్ని ml, ఒక చుక్క సబ్బు). సాయంత్రం ఆకుల రెండు వైపులా 5–7 రోజులకు ఒకసారి పిచికారీ చేయండి.', 'लेबल के अनुसार मिलाएं (आमतौर पर प्रति लीटर कुछ ml और एक बूंद साबुन)। शाम को पत्तियों के दोनों तरफ हर 5–7 दिन में छिड़कें।'),
    goodFor: ['all', 'pest', 'aphids', 'whitefly', 'mealybug', 'mites', 'fungal'],
    packSize: '250 ml',
    priceMin: 150,
    priceMax: 300,
    priceNote: 'Approximate shop price',
    safety: L('Do not spray in hot sun. Keep away from eyes and children.', 'ఎండలో పిచికారీ చేయవద్దు. కళ్ళకు, పిల్లలకు దూరంగా ఉంచండి.', 'तेज धूप में न छिड़कें। आंखों और बच्चों से दूर रखें।'),
  },
  {
    slug: 'trichoderma',
    name: L('Trichoderma viride (bio-fungicide)', 'ట్రైకోడెర్మా విరిడి (జీవ శిలీంద్ర నాశిని)', 'ट्राइकोडर्मा विरिडी (जैव फफूंदनाशक)'),
    category: 'bio',
    npk: '',
    description: L('Friendly fungus that protects roots from rot, wilt and damping-off.', 'వేరు కుళ్ళు, వడలు, నారు కుళ్ళు నుండి వేర్లను కాపాడే మంచి శిలీంధ్రం.', 'अच्छा फफूंद जो जड़ों को सड़न, उकठा और पौध गलन से बचाता है।'),
    usage: L('Mix with compost or soil, or coat seeds before sowing, as per the label.', 'లేబుల్ ప్రకారం కంపోస్ట్ లేదా మట్టిలో కలపండి, లేదా విత్తే ముందు విత్తనాలకు పట్టించండి.', 'लेबल के अनुसार कम्पोस्ट या मिट्टी में मिलाएं, या बुवाई से पहले बीजों पर लगाएं।'),
    goodFor: ['all', 'fungal', 'root_rot', 'wilt', 'seedling', 'soil_health'],
    packSize: '1 kg',
    priceMin: 150,
    priceMax: 300,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'pseudomonas',
    name: L('Pseudomonas fluorescens (bio-control)', 'సూడోమోనాస్ ఫ్లోరెసెన్స్ (జీవ నియంత్రణ)', 'स्यूडोमोनास फ्लोरेसेंस (जैव नियंत्रण)'),
    category: 'bio',
    npk: '',
    description: L('Good bacteria that help control leaf spots, blights and bacterial diseases.', 'ఆకు మచ్చలు, తెగుళ్ళు మరియు బ్యాక్టీరియా వ్యాధులను నియంత్రించే మంచి బ్యాక్టీరియా.', 'अच्छे बैक्टीरिया जो पत्ती धब्बे, झुलसा और जीवाणु रोगों को नियंत्रित करते हैं।'),
    usage: L('Spray on leaves or mix with soil as per the label, in the evening.', 'లేబుల్ ప్రకారం సాయంత్రం ఆకులపై పిచికారీ చేయండి లేదా మట్టిలో కలపండి.', 'लेबल के अनुसार शाम को पत्तियों पर छिड़कें या मिट्टी में मिलाएं।'),
    goodFor: ['all', 'fungal', 'leaf_spot', 'blight', 'bacterial'],
    packSize: '1 kg',
    priceMin: 150,
    priceMax: 300,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'bone-meal',
    name: L('Bone meal', 'ఎముకల పొడి', 'हड्डी चूरा (बोन मील)'),
    category: 'organic',
    npk: '3-15-0',
    description: L('Slow phosphorus and calcium for strong roots, flowers and fruits.', 'బలమైన వేర్లు, పూలు, కాయల కోసం నెమ్మదిగా భాస్వరం మరియు కాల్షియం ఇస్తుంది.', 'मजबूत जड़ों, फूलों और फलों के लिए धीमा फास्फोरस और कैल्शियम।'),
    usage: L('Mix 1 tablespoon per pot into the soil at planting and when flowering starts.', 'నాటేటప్పుడు మరియు పూత మొదలైనప్పుడు కుండీకి 1 చెంచా మట్టిలో కలపండి.', 'रोपाई के समय और फूल आने पर प्रति गमला 1 चम्मच मिट्टी में मिलाएं।'),
    goodFor: ['phosphorus', 'calcium', 'flowering', 'seedling', 'tomato', 'chilli', 'brinjal'],
    packSize: '1 kg',
    priceMin: 80,
    priceMax: 150,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'jeevamrutham',
    name: L('Jeevamrutham (home-made)', 'జీవామృతం (ఇంట్లో తయారీ)', 'जीवामृत (घर पर बनाएं)'),
    category: 'organic',
    npk: '',
    description: L('Natural liquid booster from cow dung, cow urine, jaggery and gram flour. Increases soil life.', 'ఆవు పేడ, ఆవు మూత్రం, బెల్లం, శనగ పిండితో చేసే సహజ ద్రవ ఎరువు. మట్టిలో జీవాన్ని పెంచుతుంది.', 'गोबर, गोमूत्र, गुड़ और बेसन से बना प्राकृतिक तरल टॉनिक। मिट्टी में जीवन बढ़ाता है।'),
    usage: L('Dilute 1 part in 10 parts water and pour around plants every 15 days.', '1 భాగానికి 10 భాగాల నీరు కలిపి ప్రతి 15 రోజులకు మొక్కల చుట్టూ పోయండి.', '1 भाग को 10 भाग पानी में मिलाकर हर 15 दिन में पौधों के चारों ओर डालें।'),
    goodFor: ['all', 'soil_health', 'nitrogen', 'healthy'],
    packSize: 'Home-made',
    priceMin: 0,
    priceMax: 50,
    priceNote: 'Cost of ingredients',
  },
  {
    slug: 'panchagavya',
    name: L('Panchagavya', 'పంచగవ్య', 'पंचगव्य'),
    category: 'organic',
    npk: '',
    description: L('Organic growth tonic sprayed on leaves for greener, stronger plants.', 'మొక్కలు పచ్చగా బలంగా పెరగడానికి ఆకులపై చల్లే సేంద్రియ టానిక్.', 'हरे और मजबूत पौधों के लिए पत्तियों पर छिड़कने वाला जैविक टॉनिक।'),
    usage: L('Spray about 30 ml in 1 litre of water every 15 days, or as per the label.', 'లీటరు నీటిలో సుమారు 30 ml కలిపి 15 రోజులకు ఒకసారి, లేదా లేబుల్ ప్రకారం పిచికారీ చేయండి.', '1 लीटर पानी में लगभग 30 ml मिलाकर हर 15 दिन, या लेबल के अनुसार छिड़कें।'),
    goodFor: ['all', 'healthy', 'flowering', 'nitrogen'],
    packSize: '1 litre',
    priceMin: 150,
    priceMax: 300,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'npk-19-19-19',
    name: L('NPK 19:19:19 (water soluble)', 'NPK 19:19:19 (నీటిలో కరిగే)', 'NPK 19:19:19 (पानी में घुलनशील)'),
    category: 'chemical',
    npk: '19-19-19',
    description: L('Balanced quick feed with nitrogen, phosphorus and potassium for weak, slow-growing plants.', 'బలహీనంగా, నెమ్మదిగా పెరిగే మొక్కలకు నత్రజని, భాస్వరం, పొటాష్ సమానంగా ఉండే త్వరిత ఎరువు.', 'कमजोर, धीमे बढ़ने वाले पौधों के लिए नाइट्रोजन, फास्फोरस और पोटाश वाला संतुलित त्वरित पोषण।'),
    usage: L('Dissolve as per the label (small amount per litre) and spray or water every 10–15 days.', 'లేబుల్ ప్రకారం (లీటరుకు కొద్దిగా) కరిగించి 10–15 రోజులకు ఒకసారి పిచికారీ లేదా నీళ్ళతో పోయండి.', 'लेबल के अनुसार (प्रति लीटर थोड़ी मात्रा) घोलकर हर 10–15 दिन छिड़कें या पानी के साथ दें।'),
    goodFor: ['all', 'nitrogen', 'phosphorus', 'potassium', 'flowering'],
    packSize: '1 kg',
    priceMin: 120,
    priceMax: 250,
    priceNote: 'Approximate shop price',
    safety: L('Too much burns roots. Never exceed the label dose.', 'ఎక్కువ వేస్తే వేర్లు కాలిపోతాయి. లేబుల్ మోతాదు మించవద్దు.', 'ज्यादा डालने से जड़ें जल जाती हैं। लेबल की मात्रा से ज्यादा न डालें।'),
  },
  {
    slug: 'urea',
    name: L('Urea (46% nitrogen)', 'యూరియా (46% నత్రజని)', 'यूरिया (46% नाइट्रोजन)'),
    category: 'chemical',
    npk: '46-0-0',
    description: L('Fast nitrogen for yellow older leaves and slow leafy growth.', 'ముదురు ఆకులు పసుపు రంగుకు మారడం, ఆకుల పెరుగుదల తక్కువగా ఉంటే త్వరిత నత్రజని.', 'पुरानी पत्तियों के पीलेपन और धीमी पत्ती वृद्धि के लिए तेज नाइट्रोजन।'),
    usage: L('Use very little for pots: a pinch dissolved in water, as per the label. Never put dry urea near stems.', 'కుండీలకు చాలా కొద్దిగా: లేబుల్ ప్రకారం చిటికెడు నీటిలో కరిగించండి. పొడి యూరియాను కాండం దగ్గర వేయవద్దు.', 'गमलों के लिए बहुत कम: लेबल के अनुसार एक चुटकी पानी में घोलें। सूखा यूरिया तने के पास न डालें।'),
    goodFor: ['nitrogen', 'leafy', 'spinach', 'amaranthus'],
    packSize: '45 kg bag',
    priceMin: 266,
    priceMax: 267,
    priceNote: 'Government fixed MRP (₹266.50 per 45 kg bag)',
    safety: L('Overuse burns plants and harms soil. Prefer organic options for terrace gardens.', 'ఎక్కువ వాడితే మొక్కలు కాలిపోతాయి, మట్టి పాడవుతుంది. టెర్రస్ తోటలకు సేంద్రియ ఎరువులు మేలు.', 'ज्यादा उपयोग से पौधे जलते हैं और मिट्टी खराब होती है। छत बागवानी में जैविक विकल्प बेहतर हैं।'),
  },
  {
    slug: 'dap',
    name: L('DAP (Di-ammonium phosphate)', 'DAP (డై అమ్మోనియం ఫాస్ఫేట్)', 'डीएपी (डाई-अमोनियम फॉस्फेट)'),
    category: 'chemical',
    npk: '18-46-0',
    description: L('Phosphorus and nitrogen for root growth at planting time.', 'నాటే సమయంలో వేర్ల పెరుగుదలకు భాస్వరం మరియు నత్రజని.', 'रोपाई के समय जड़ वृद्धि के लिए फास्फोरस और नाइट्रोजन।'),
    usage: L('A small amount mixed into soil before planting, as per the label. Not for frequent use in pots.', 'నాటే ముందు లేబుల్ ప్రకారం కొద్దిగా మట్టిలో కలపండి. కుండీలలో తరచుగా వాడవద్దు.', 'रोपाई से पहले लेबल के अनुसार थोड़ी मात्रा मिट्टी में मिलाएं। गमलों में बार-बार न डालें।'),
    goodFor: ['phosphorus', 'seedling'],
    packSize: '50 kg bag',
    priceMin: 1350,
    priceMax: 1350,
    priceNote: 'Government fixed MRP (₹1,350 per 50 kg bag)',
  },
  {
    slug: 'mop',
    name: L('MOP (Muriate of potash)', 'MOP (మ్యూరియేట్ ఆఫ్ పొటాష్)', 'एमओपी (म्यूरेट ऑफ पोटाश)'),
    category: 'chemical',
    npk: '0-0-60',
    description: L('Potassium for brown leaf edges, weak stems and better fruit size and taste.', 'ఆకు అంచులు గోధుమ రంగు, బలహీన కాండం ఉంటే, కాయల పరిమాణం రుచి కోసం పొటాష్.', 'पत्ती के भूरे किनारों, कमजोर तने और बेहतर फल आकार व स्वाद के लिए पोटाश।'),
    usage: L('A small amount at flowering and fruiting, as per the label.', 'పూత మరియు కాపు సమయంలో లేబుల్ ప్రకారం కొద్దిగా.', 'फूल और फल आने के समय लेबल के अनुसार थोड़ी मात्रा।'),
    goodFor: ['potassium', 'flowering', 'fruiting'],
    packSize: '50 kg bag',
    priceMin: 1550,
    priceMax: 1800,
    priceNote: 'Approximate price, check at shop',
  },
  {
    slug: 'epsom-salt',
    name: L('Epsom salt (Magnesium sulphate)', 'ఎప్సమ్ సాల్ట్ (మెగ్నీషియం సల్ఫేట్)', 'एप्सम सॉल्ट (मैग्नीशियम सल्फेट)'),
    category: 'micronutrient',
    npk: '',
    description: L('Magnesium for yellowing between green veins on older leaves.', 'ముదురు ఆకులపై పచ్చ ఈనెల మధ్య పసుపు రంగు వస్తే మెగ్నీషియం.', 'पुरानी पत्तियों पर हरी नसों के बीच पीलापन होने पर मैग्नीशियम।'),
    usage: L('About 1 teaspoon in 1 litre of water, sprayed once in 2–3 weeks.', 'లీటరు నీటిలో సుమారు 1 చెంచా కలిపి 2–3 వారాలకు ఒకసారి పిచికారీ.', '1 लीटर पानी में लगभग 1 चम्मच मिलाकर 2–3 हफ्ते में एक बार छिड़कें।'),
    goodFor: ['magnesium', 'tomato', 'chilli', 'rose'],
    packSize: '1 kg',
    priceMin: 60,
    priceMax: 120,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'gypsum',
    name: L('Gypsum (Calcium sulphate)', 'జిప్సం (కాల్షియం సల్ఫేట్)', 'जिप्सम (कैल्शियम सल्फेट)'),
    category: 'micronutrient',
    npk: '',
    description: L('Calcium for blossom-end rot (black bottom on tomato, brinjal, chilli fruits).', 'కాయల అడుగు నల్లగా కుళ్ళడం (టమాటా, వంకాయ, మిరప) సమస్యకు కాల్షియం.', 'फल के निचले हिस्से के सड़ने (टमाटर, बैंगन, मिर्च) के लिए कैल्शियम।'),
    usage: L('Mix 1 tablespoon per pot into the soil and keep watering regular.', 'కుండీకి 1 చెంచా మట్టిలో కలిపి క్రమం తప్పకుండా నీరు పోయండి.', 'प्रति गमला 1 चम्मच मिट्टी में मिलाएं और नियमित पानी दें।'),
    goodFor: ['calcium', 'tomato', 'brinjal', 'chilli', 'soil_health'],
    packSize: '1 kg',
    priceMin: 40,
    priceMax: 100,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'yellow-sticky-traps',
    name: L('Yellow sticky traps', 'పసుపు జిగురు అట్టలు', 'पीले चिपचिपे ट्रैप'),
    category: 'pest_control',
    npk: '',
    description: L('Catch whitefly, aphids, leaf miners and fungus gnats without chemicals.', 'రసాయనాలు లేకుండా తెల్లదోమ, పేనుబంక, ఆకు తొలుచు పురుగులను పట్టుకుంటాయి.', 'बिना रसायन के सफेद मक्खी, माहू और लीफ माइनर पकड़ते हैं।'),
    usage: L('Hang 1–2 traps just above the plants. Replace when full.', 'మొక్కల పైన 1–2 అట్టలు వేలాడదీయండి. నిండినప్పుడు మార్చండి.', 'पौधों के ठीक ऊपर 1–2 ट्रैप लटकाएं। भर जाने पर बदलें।'),
    goodFor: ['pest', 'whitefly', 'aphids', 'leaf_miner'],
    packSize: 'Pack of 10',
    priceMin: 150,
    priceMax: 300,
    priceNote: 'Approximate shop price',
  },
  {
    slug: 'garlic-chilli-spray',
    name: L('Garlic–chilli spray (home-made)', 'వెల్లుల్లి–మిరప ద్రావణం (ఇంట్లో తయారీ)', 'लहसुन–मिर्च स्प्रे (घर पर बनाएं)'),
    category: 'pest_control',
    npk: '',
    description: L('Home-made spray that keeps soft insects and caterpillars away.', 'మెత్తని పురుగులు, గొంగళి పురుగులను దూరంగా ఉంచే ఇంటి ద్రావణం.', 'घर का बना स्प्रे जो नरम कीड़ों और इल्लियों को दूर रखता है।'),
    usage: L('Grind garlic and green chillies, soak overnight in water, filter, dilute well and spray in the evening.', 'వెల్లుల్లి, పచ్చిమిర్చి రుబ్బి రాత్రంతా నీటిలో నానబెట్టి, వడకట్టి, బాగా పలుచన చేసి సాయంత్రం పిచికారీ చేయండి.', 'लहसुन और हरी मिर्च पीसकर रात भर पानी में भिगोएं, छानें, अच्छी तरह पतला करें और शाम को छिड़कें।'),
    goodFor: ['pest', 'aphids', 'caterpillar'],
    packSize: 'Home-made',
    priceMin: 0,
    priceMax: 30,
    priceNote: 'Cost of ingredients',
    safety: L('Wear gloves and keep away from eyes.', 'చేతి తొడుగులు వాడండి, కళ్ళకు దూరంగా ఉంచండి.', 'दस्ताने पहनें और आंखों से दूर रखें।'),
  },
];

export function createSeedFertilizers(): FertilizerProduct[] {
  const now = new Date().toISOString();
  return SEED.map((item) => ({ ...item, id: `fert-${item.slug}`, active: true, updatedAt: now }));
}

// ------------------------------------------------------------- matching

/** Words in the diagnosis / question -> catalog tags. */
const KEYWORD_TAGS: Array<[RegExp, string[]]> = [
  [/nitrogen|yellow(ing)? (older |lower )?leaves|pale|పసుపు|నత్రజని|पीली|नाइट्रोजन/i, ['nitrogen']],
  [/phosph|purple|భాస్వర|फास्फोरस|बैंगनी/i, ['phosphorus']],
  [/potass|potash|brown (leaf )?edge|scorch|పొటాష్|పొటాషియం|पोटाश/i, ['potassium']],
  [/magnes|interveinal|between (the )?veins|మెగ్నీషియం|मैग्नीशियम/i, ['magnesium']],
  [/calcium|blossom.?end|bottom rot|కాల్షియం|कैल्शियम/i, ['calcium']],
  [/aphid|పేనుబంక|माहू|एफिड/i, ['aphids', 'pest']],
  [/white ?fl(y|ies)|తెల్లదోమ|सफेद मक्खी/i, ['whitefly', 'pest']],
  [/mealy|పిండి నల్లి|मिलीबग/i, ['mealybug', 'pest']],
  [/mite|spider|నల్లి|माइट/i, ['mites', 'pest']],
  [/caterpillar|worm|larva|borer|గొంగళి|పురుగు|इल्ली|कीड़ा/i, ['caterpillar', 'pest']],
  [/leaf ?miner|ఆకు తొలుచు/i, ['leaf_miner', 'pest']],
  [/fung|mildew|blight|spot|rust|mould|mold|తెగులు|మచ్చ|బూజు|फफूंद|झुलसा|धब्बा/i, ['fungal', 'leaf_spot', 'blight']],
  [/rot|wilt|damping|కుళ్ళు|వడలు|सड़न|उकठा/i, ['root_rot', 'wilt', 'fungal']],
  [/bacteri|బ్యాక్టీరియా|जीवाणु/i, ['bacterial']],
  [/flower|fruit|పూత|కాపు|फूल|फल/i, ['flowering', 'fruiting']],
];

const REASON: Record<string, { en: string; te: string; hi: string }> = {
  nitrogen: L('Gives nitrogen for green leaves.', 'పచ్చని ఆకుల కోసం నత్రజని ఇస్తుంది.', 'हरी पत्तियों के लिए नाइट्रोजन देता है।'),
  phosphorus: L('Gives phosphorus for roots and flowers.', 'వేర్లు, పూల కోసం భాస్వరం ఇస్తుంది.', 'जड़ों और फूलों के लिए फास्फोरस देता है।'),
  potassium: L('Gives potassium for strong plants and fruits.', 'బలమైన మొక్కలు, కాయల కోసం పొటాష్ ఇస్తుంది.', 'मजबूत पौधों और फलों के लिए पोटाश देता है।'),
  magnesium: L('Fixes magnesium shortage.', 'మెగ్నీషియం లోపాన్ని సరిచేస్తుంది.', 'मैग्नीशियम की कमी दूर करता है।'),
  calcium: L('Fixes calcium shortage (fruit bottom rot).', 'కాల్షియం లోపాన్ని (కాయ అడుగు కుళ్ళు) సరిచేస్తుంది.', 'कैल्शियम की कमी (फल सड़न) दूर करता है।'),
  pest: L('Controls the insects safely.', 'పురుగులను సురక్షితంగా నియంత్రిస్తుంది.', 'कीड़ों को सुरक्षित रूप से नियंत्रित करता है।'),
  fungal: L('Helps control the fungal disease.', 'శిలీంధ్ర తెగులును నియంత్రించడంలో సహాయపడుతుంది.', 'फफूंद रोग को नियंत्रित करने में मदद करता है।'),
  flowering: L('Supports flowering and fruiting.', 'పూత, కాపుకు సహాయపడుతుంది.', 'फूल और फल आने में मदद करता है।'),
  soil_health: L('Keeps the soil healthy.', 'మట్టిని ఆరోగ్యంగా ఉంచుతుంది.', 'मिट्टी को स्वस्थ रखता है।'),
  seedling: L('Good for young plants and sowing.', 'చిన్న మొక్కలు, విత్తనాలకు మంచిది.', 'छोटे पौधों और बुवाई के लिए अच्छा।'),
  healthy: L('Keeps healthy plants growing well.', 'ఆరోగ్యకరమైన మొక్కలు బాగా పెరగడానికి.', 'स्वस्थ पौधों की अच्छी बढ़त के लिए।'),
};

const TAG_GROUP: Record<string, string> = {
  aphids: 'pest', whitefly: 'pest', mealybug: 'pest', mites: 'pest', caterpillar: 'pest', leaf_miner: 'pest', root_pest: 'pest',
  leaf_spot: 'fungal', blight: 'fungal', root_rot: 'fungal', wilt: 'fungal', bacterial: 'fungal',
  fruiting: 'flowering',
};

const SPECIFIC_TAGS = new Set(['nitrogen', 'phosphorus', 'potassium', 'magnesium', 'calcium', 'aphids', 'whitefly', 'mealybug', 'mites', 'caterpillar', 'leaf_miner', 'root_rot', 'wilt', 'leaf_spot', 'blight', 'bacterial']);

export interface FertilizerQuery {
  /** Free text: diagnosis, cause, question. */
  text?: string;
  problemCategory?: 'pest' | 'disease' | 'nutrient_deficiency' | 'healthy' | 'unclear' | string;
  cropSlug?: string;
  /** Prefer organic first (default true: terrace / balcony growers). */
  organicFirst?: boolean;
  stage?: 'sowing' | 'growing';
  limit?: number;
}

/** Picks the best catalog products for a diagnosis or question. Never invents products. */
export function suggestFertilizers(
  catalog: FertilizerProduct[],
  query: FertilizerQuery,
  language: LanguageCode
): FertilizerSuggestion[] {
  const tags = new Set<string>();
  const text = query.text || '';
  // Blossom-end rot is a calcium problem, not a fungal rot.
  const calciumRot = /blossom.?end|bottom rot|కాయ అడుగు/i.test(text);
  for (const [pattern, mapped] of KEYWORD_TAGS) {
    if (calciumRot && mapped.includes('root_rot')) continue;
    if (pattern.test(text)) mapped.forEach((tag) => tags.add(tag));
  }
  if (query.problemCategory === 'pest') tags.add('pest');
  if (query.problemCategory === 'disease') tags.add('fungal');
  if (query.problemCategory === 'nutrient_deficiency' && ![...tags].some((t) => ['nitrogen', 'phosphorus', 'potassium', 'magnesium', 'calcium'].includes(t))) tags.add('nitrogen');
  if (query.problemCategory === 'healthy') tags.add('healthy');
  if (query.stage === 'sowing') {
    tags.add('seedling');
    tags.add('soil_health');
  }
  if (tags.size === 0) tags.add('soil_health');

  const organicFirst = query.organicFirst !== false;
  const scored = catalog
    .filter((product) => product.active !== false)
    .map((product) => {
      const matched = product.goodFor.filter((tag) => tags.has(tag));
      // Specific problems (a nutrient, an insect) count more than general tags.
      let score = matched.reduce((sum, tag) => sum + (SPECIFIC_TAGS.has(tag) ? 15 : 8), 0);
      if (query.cropSlug && product.goodFor.includes(query.cropSlug)) score += 4;
      if (organicFirst && (product.category === 'organic' || product.category === 'bio' || product.category === 'pest_control')) score += 3;
      if (product.category === 'chemical' && /bag/i.test(product.packSize)) score -= 2; // big bags suit fields, not pots
      return { product, matched, score };
    })
    .filter((item) => item.matched.length > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, query.limit ?? 3).map(({ product, matched }) => {
    const group = TAG_GROUP[matched[0]] || matched[0];
    const reason = REASON[group] || REASON.soil_health;
    return { product, reason: reason[language] || reason.en };
  });
}
