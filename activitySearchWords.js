// The words the activity search knows. Data only: edit this file to teach it new ones.
// No names, addresses or parcel IDs here: this file is public.
//
// CONCEPTS: one row per subject.
//   words     mean the same thing. Searching any of them finds all of them.
//   includes  are kinds of it. Searching "animal" finds "deer"; searching "deer" does not find "dog".
//   related   often go with the subject. Found too, but listed under Related.
//   "a b"     the words next to each other, in this order.
//   "~a b"    the words near each other (NEAR_WORDS), in any order.
//   "?a"      a word with several meanings. It counts only when the record also has a `context` word
//             ("racing" needs a car, a road...), or when it is on a request that is about the subject.
//             "?~a b" is allowed.
//   context   the words that settle it.
//   not       phrases where the word means something else ("high speed internet"). Never a match.
// Endings are handled (speeding, speeds, speed), so one form of a word is enough.

export const CONCEPTS = [
  // Traffic
  { id: "speeding", label: "speeding",
    words: ["speeding", "speeder", "?too fast", "?so fast", "driving fast", "?going fast", "excessive speed", "high speed", "flying down", "flying through", "flying by", "race track", "racetrack", "drag racing", "~street racing", "~night racing", "~teenager racing", "~drive fast", "~car fast", "~traffic fast", "~vehicle fast", "~truck fast", "~car racing",
      "35 in a 25", "40 in a 25", "45 in a 25", "50 in a 25", "55 in a 25", "60 in a 25", "45 in a 35", "50 in a 35", "55 in a 35", "60 in a 35", "60 in a 45", "70 in a 45"],
    related: ["traffic calming", "speed hump", "speed bump", "speed limit", "posted limit", "?lower limit", "radar trailer", "radar sign", "?radar", "mph", "85th percentile", "?reckless", "?racing"],
    context: ["car", "vehicle", "driver", "driving", "truck", "van", "motorcycle", "traffic", "motorist", "speed", "road", "street", "lane", "police"],
    not: ["high speed internet", "speed internet", "internet speed", "~internet speed", "wind speed", "download speed", "speed dial", "up to speed"] },
  { id: "calming", label: "traffic calming", words: ["traffic calming"], includes: ["speed hump", "speed bump", "speed table", "speed cushion", "chicane", "bump out", "bumpout", "road diet"], related: ["radar trailer", "speed study", "speed limit"] },
  { id: "hump", label: "speed humps", words: ["speed hump", "speed bump", "speed table", "speed cushion"], related: ["traffic calming"] },
  { id: "speedlimit", label: "speed limit", words: ["speed limit", "posted limit", "posted speed"], context: ["speed", "road", "street", "traffic", "mph"], related: ["?lower limit", "speed study", "mph", "85th percentile"] },
  { id: "traffic", label: "traffic", words: ["traffic", "congestion"], includes: ["traffic volume", "volume count", "cut through"], related: ["rush hour"] },
  { id: "stopsign", label: "stop sign", words: ["stop sign"], includes: ["ran the stop", "running the stop", "blowing through the stop", "rolling through the stop"], related: ["sight distance", "damaged or missing sign"] },
  { id: "signal", label: "traffic signal", words: ["traffic signal", "traffic light", "red light", "stop light", "stoplight"], includes: ["signal timing"], related: ["intersection"] },
  { id: "sign", label: "signs", words: ["sign", "signage"], not: ["sign the", "sign it", "please sign"] },
  { id: "roadsign", label: "road signs", words: ["road sign", "street sign", "traffic sign"], includes: ["stop sign", "yield sign", "speed limit sign", "no parking sign"], related: ["damaged or missing sign"] },
  { id: "illegalsign", label: "illegal signs", words: ["illegal sign", "row sign", "right of way sign", "sign in row", "sign in the row", "sign in right of way", "sign in the right of way", "~sign row", "~sign right of way", "bandit sign"], includes: ["political sign", "campaign sign", "yard sign", "real estate sign", "open house sign", "advertising sign", "~sign utility pole", "~sign telephone pole"], not: ["in a row"] },
  { id: "sight", label: "sight distance", words: ["sight distance", "sight line", "line of sight", "blind corner", "blind spot"], includes: ["~cannot see", "~cant see"], related: ["overgrown", "hedge"] },
  { id: "crash", label: "crash", words: ["crash", "accident", "collision", "wreck", "hit and run"], related: ["near miss", "guide rail", "guardrail"] },
  { id: "guardrail", label: "guardrail", words: ["guardrail", "guard rail", "guide rail", "guiderail"] },
  { id: "pedestrian", label: "pedestrians", words: ["pedestrian"], includes: ["crosswalk", "crossing guard", "~walk safe"], related: ["sidewalk", "school zone"] },
  { id: "crosswalk", label: "crosswalk", words: ["crosswalk", "pedestrian crossing"], related: ["pedestrian"] },
  { id: "parking", label: "parking", words: ["parking", "no parking"], related: ["fire lane", "abandoned vehicle"] },
  { id: "truck", label: "trucks", not: ["semi annual", "semi annually", "semi detached"], words: ["truck", "tractor trailer", "semi", "heavy vehicle"], related: ["weight limit", "posted and bonded"] },

  // Streets
  { id: "pothole", label: "damaged road", words: ["pothole", "pot hole", "damaged road", "road damage", "~hole pavement", "~hole road", "~hole street"], includes: ["broken pavement", "pavement failure", "road is sinking"], related: ["?patch", "pavement", "?crack"], context: ["road", "street", "pavement", "asphalt", "hole", "lane"] },
  { id: "paving", label: "paving", words: ["paving", "repaving", "resurfacing", "blacktop"], not: ["overlay district", "zoning overlay"], includes: ["overlay", "asphalt", "seal coat", "oil and chip", "tar and chip"], related: ["pavement", "crack seal", "road condition"] },
  { id: "sidewalk", label: "sidewalk", words: ["sidewalk", "side walk", "walkway"], includes: ["curb ramp", "ada ramp"], related: ["trip hazard"] },
  { id: "uneven", label: "uneven surface", words: ["uneven", "heaved", "trip hazard", "tripping hazard", "~slab raised", "~slab lifted"], related: ["?crack", "?broken"], context: ["sidewalk", "slab", "concrete", "curb"] },
  { id: "curbcut", label: "curb cut", words: ["curb cut", "driveway apron", "access drive"], related: ["driveway", "highway occupancy", "road occupancy"] },
  { id: "driveway", label: "driveway", words: ["driveway", "drive way"], includes: ["curb cut", "access drive"], related: ["highway occupancy", "road occupancy"] },
  { id: "streetlight", label: "street light", words: ["street light", "streetlight", "street lamp", "light pole", "lamp", "light out", "~light out", "~light burnt", "~light burned"] },
  { id: "snow", label: "snow and ice", words: ["snow", "winter maintenance"], includes: ["plow", "ice", "salting", "road salt", "shovel", "road not cleared", "hydrant not cleared", "winter event"], related: ["slippery", "cinder"], not: ["ice cream"] },
  { id: "plow", label: "plowing", words: ["plow", "snow plow", "snowplow", "snow removal", "road not cleared", "street not cleared", "road not salted"], related: ["snow", "?mailbox"], context: ["snow", "plow", "winter"] },
  { id: "shovel", label: "shoveling", words: ["shovel", "sidewalk not cleared", "walk not cleared"], includes: ["~snow sidewalk", "~ice sidewalk", "~snow path", "~ice path"], related: ["hydrant not cleared"] },
  { id: "ice", label: "ice", not: ["ice cream"], words: ["ice", "slippery"], includes: ["salting", "road salt"], related: ["snow"] },
  { id: "row", label: "right of way", words: ["right of way", "rightofway", "row", "r o w"], includes: ["road occupancy", "highway occupancy", "hop permit"], related: ["easement"], not: ["in a row", "row home", "row house", "row of"] },

  // Water
  { id: "flooding", label: "flooding", words: ["flooding", "flood", "standing water", "ponding", "under water", "took on water", "~water sits", "~water sitting", "~water basement", "~water yard", "~water pooling"], related: ["drainage", "runoff", "heavy rain", "clogged"] },
  { id: "drainage", label: "drainage", words: ["drainage", "drain", "runoff", "run off"], includes: ["swale"], related: ["standing water", "ponding", "inlet", "culvert", "flooding", "clogged", "~water sits"] },
  { id: "stormwater", label: "stormwater", words: ["stormwater", "storm water"], includes: ["drainage", "runoff", "swale", "inlet", "culvert", "detention basin", "retention basin", "detention pond", "outfall", "bmp"], related: ["flooding", "standing water"] },
  { id: "inlet", label: "storm inlet", words: ["inlet", "storm drain", "catch basin", "storm grate", "~inlet grate"], related: ["grate", "storm sewer", "clogged", "manhole"] },
  { id: "culvert", label: "culvert", words: ["culvert", "cross pipe", "pipe under"], includes: ["headwall"], related: ["washout"] },
  { id: "basin", label: "stormwater basin", words: ["detention basin", "retention basin", "detention pond", "retention pond", "stormwater pond", "infiltration basin"], related: ["rain garden", "bmp"] },
  { id: "erosion", label: "erosion", words: ["erosion", "eroding", "washout", "washed out", "sediment", "cutting a channel"], includes: ["streambank", "silt"], related: ["runoff", "mud"] },
  { id: "stream", label: "streams", words: ["stream", "creek", "streambank", "stream bank", "creek bank"] },
  { id: "floodplain", label: "floodplain", words: ["floodplain", "flood plain", "flood zone", "floodway"], includes: ["fema", "flood insurance", "elevation certificate", "flood map", "loma"] },
  { id: "sinkhole", label: "sinkhole", words: ["sinkhole", "sink hole"], related: ["karst", "subsidence"] },
  { id: "sewer", label: "sewer", words: ["sewer", "sewage", "sanitary sewer"], includes: ["sewer lateral"], related: ["septic", "manhole", "odor"] },
  { id: "waterline", label: "water main", words: ["water main", "waterline", "water line", "water break"], related: ["hydrant", "water pressure"] },

  // Land use
  { id: "zoning", label: "zoning", words: ["zoning", "zoning district"], includes: ["rezoning", "permitted use", "conditional use"], related: ["variance", "setback", "overlay district"] },
  { id: "variance", label: "variance", words: ["variance", "zoning hearing", "zhb"], related: ["special exception", "setback", "appeal"] },
  { id: "setback", label: "setback", words: ["setback", "set back", "yard requirement"], includes: ["side yard", "rear yard"], related: ["variance", "property line"] },
  { id: "subdivision", label: "subdivision", words: ["subdivision", "subdivide"], includes: ["lot consolidation", "replot", "lot addition"], related: ["land development", "plat"] },
  { id: "landdev", label: "land development", words: ["land development", "development plan", "new development"], includes: ["site plan", "saldo"], related: ["subdivision", "planning commission", "impact study"] },
  { id: "permit", label: "permit", words: ["permit"], related: ["inspection", "code official"] },
  { id: "accessory", label: "accessory structures", words: ["accessory structure", "accessory building", "outbuilding"], not: ["garage sale"], includes: ["shed", "garage", "carport"], related: ["setback"] },
  { id: "fence", label: "fence", words: ["fence", "fencing"], related: ["property line", "retaining wall"] },
  { id: "adu", label: "accessory dwelling", words: ["accessory dwelling", "adu", "in law suite", "inlaw suite", "granny flat", "second unit"], related: ["duplex"] },
  { id: "duplex", label: "duplex", words: ["duplex", "two family"], related: ["accessory dwelling"] },
  { id: "str", label: "short-term rental", words: ["short term rental", "airbnb", "vrbo", "vacation rental", "str"], related: ["rental permit", "occupancy"], not: ["highway occupancy", "road occupancy", "certificate of occupancy"] },
  { id: "rental", label: "rentals", words: ["rental", "rental property"], includes: ["landlord", "tenant", "student housing", "airbnb", "vrbo"], related: ["occupancy"], not: ["highway occupancy", "road occupancy", "certificate of occupancy"] },
  { id: "easement", label: "easement", words: ["easement"], related: ["right of way", "deed"] },
  { id: "boundary", label: "property line", words: ["property line", "boundary line", "lot line", "property corner"], includes: ["encroachment", "encroaching"], related: ["survey", "deed"] },

  // Code enforcement, parks, public
  { id: "enforcement", label: "code enforcement", words: ["code enforcement", "ordinance enforcement"], includes: ["violation", "citation"] },
  { id: "violation", label: "violations", words: ["violation"], related: ["citation", "noncompliance"] },
  { id: "hoa", label: "HOA matters", words: ["hoa", "homeowners association", "home owners association"], related: ["civil matter", "private matter", "neighbor dispute", "covenant", "deed restriction"] },
  { id: "weeds", label: "tall grass", words: ["tall grass", "high grass", "long grass", "weeds", "~grass tall", "~grass high", "~grass feet", "~grass mowed", "~grass cut", "unmowed", "~not mowed", "~lawn mowed"], related: ["overgrown", "mow"] },
  { id: "overgrown", label: "overgrown", words: ["overgrown", "overgrowth"], includes: ["tall grass", "weeds"], related: ["prune", "trim"] },
  { id: "bushes", label: "bushes", words: ["bush", "shrub", "hedge", "overgrown bushes", "overgrown shrubs"], related: ["overgrown"] },
  { id: "prune", label: "pruning", words: ["prune", "trim", "canopy raising", "cut back"], includes: ["low branches", "low limbs", "low hanging", "~branches blocking", "~branches hanging", "~limbs hanging", "overhanging"], related: ["overgrown"] },
  { id: "unsanitary", label: "unsanitary conditions", words: ["unsanitary"], includes: ["rodent", "rats", "mice", "infestation", "feces", "dog waste", "sewage", "rotting", "maggots"], related: ["smell", "garbage", "trash"] },
  { id: "rodent", label: "rodents", words: ["rodent", "rats", "mice", "vermin"], related: ["infestation"] },
  { id: "smell", label: "smell", words: ["smell", "odor", "stink"] },
  { id: "dogwaste", label: "dog waste", words: ["dog waste", "dog poop", "dog feces", "pet waste", "~dog feces", "~dog mess", "~dog clean"] },
  { id: "vandalism", label: "vandalism", words: ["vandalism", "vandalized"], includes: ["graffiti", "spray paint"] },
  { id: "graffiti", label: "graffiti", words: ["graffiti", "spray paint"], related: ["vandalism"] },
  { id: "discharge", label: "illicit discharge", words: ["illicit discharge", "pollution", "spill"], includes: ["~discharge stream", "~discharge drain", "~oil drain", "~paint drain", "~oil stream", "~chemical drain", "~chemical stream"] },
  { id: "hazard", label: "hazards", words: ["hazard", "hazardous"], related: ["dangerous", "unsafe"] },
  { id: "damaged", label: "damaged", words: ["damaged", "broken", "cracked", "repair", "busted"] },
  { id: "junk", label: "junk and trash", words: ["junk", "trash", "garbage", "rubbish", "litter"], includes: ["debris", "dumping", "dumpster"], related: ["property maintenance"] },
  { id: "abandoned", label: "abandoned vehicle", words: ["abandoned vehicle", "abandoned car", "junk car", "junk vehicle", "unregistered vehicle"], includes: ["~car expired", "~vehicle expired"] },
  { id: "rv", label: "campers and trailers", words: ["rv", "camper", "motor home", "motorhome", "recreational vehicle"], related: ["trailer", "boat"], not: ["trailer park", "radar trailer"] },
  { id: "bins", label: "trash cans", words: ["trash can", "garbage can", "trash bin", "recycling bin"] },
  { id: "chickens", label: "chickens", words: ["chicken", "rooster", "hens"] },
  { id: "noise", label: "noise", words: ["noise", "loud"], includes: ["barking", "loud music"], related: ["?party", "quiet hours", "?disturbance"], context: ["loud", "music", "night", "weekend", "neighbor", "noise", "late", "police"] },
  { id: "tree", label: "trees", words: ["tree"], includes: ["limbs", "dead ash"], related: ["stump", "leaning", "branches"] },
  { id: "treedown", label: "fallen trees", words: ["fallen tree", "tree down", "tree fell", "downed tree", "broken tree", "~tree fallen", "~tree fell", "~tree broken", "~limbs down"], related: ["leaning"] },
  { id: "planting", label: "tree planting", words: ["tree planting", "plant a tree", "new tree", "plant tree", "~replace tree"] },
  { id: "pest", label: "tree disease and pests", words: ["pest", "insect", "tree disease", "diseased tree", "disease pest"], includes: ["lanternfly", "ash borer", "beetle", "spongy moth", "gypsy moth", "bagworm", "fungus", "blight"] },
  { id: "lanternfly", label: "spotted lanternfly", words: ["lanternfly", "spotted lanternfly"], related: ["disease pest"] },
  { id: "ashborer", label: "ash borer", words: ["ash borer", "emerald ash borer"], related: ["disease pest", "dead ash"] },
  { id: "fallen", label: "knocked over", words: ["knocked over", "knocked down", "fell down", "fell over", "fallen"] },
  { id: "yardrefuse", label: "yard refuse", words: ["yard refuse", "yard waste"], includes: ["leaf collection", "leaf pickup", "brush collection", "brush pickup", "~brush picked", "~leaves picked", "~brush curb", "~leaves curb", "~brush pile", "bagged leaves"] },
  { id: "brush", label: "brush collection", words: ["brush collection", "brush pickup", "~brush picked", "~brush curb", "~brush pile"], related: ["yard refuse", "yard waste"] },
  { id: "leafpickup", label: "leaf collection", words: ["leaf collection", "leaf pickup", "bagged leaves", "~leaves picked", "~leaves curb"], related: ["yard refuse", "yard waste"] },
  { id: "playground", label: "playgrounds", words: ["playground", "play equipment"], includes: ["swing", "damaged equipment"] },
  { id: "animal", label: "animals", words: ["animal"], includes: ["dog", "deer", "stray", "wildlife", "roadkill"] },
  { id: "trail", label: "trails and paths", words: ["trail", "path", "greenway"], includes: ["bikeway"], related: ["bike lane"] },
  { id: "sharedpath", label: "shared paths", words: ["shared path", "shared use path", "bike path", "multi use path", "bikeway"], related: ["trail"] },
  { id: "police", label: "police", words: ["police", "police officer", "officer"], related: ["patrol", "citation"], not: ["zoning officer", "code officer", "codes officer", "records officer", "sewage officer", "enforcement officer"] },
];

// Words people add that say "someone told us something". They never have to be in the
// record: "speeding complaint" finds a record about speeding that never says "complaint".
export const SOFT_WORDS = [
  "complaint", "issue", "problem", "concern", "report", "reported", "inquiry", "question",
  "request", "call", "called", "caller", "note", "email", "history", "information", "info", "resident", "people", "down", "out",
  "north", "south", "east", "west",
];

// When the search says "complaint": records that sound like one rank higher, whatever their words.
export const COMPLAINT_SIGNS = ["complaint", "upset", "angry", "concerned", "worried", "unhappy", "frustrated", "tired of", "fed up", "dangerous", "unsafe", "wants", "asked for", "reports"];

// Words that carry no meaning in a search.
export const STOP_WORDS = [
  "a", "an", "the", "of", "on", "in", "at", "to", "for", "from", "by", "with", "and", "or", "is", "are", "was", "were", "be", "been",
  "it", "its", "this", "that", "these", "those", "there", "any", "anything", "all", "about", "regarding", "concerning", "related",
  "mention", "mentioning", "mentions", "find", "show", "me", "my", "our", "we", "us", "i", "you", "have", "has", "had", "do", "does", "did",
  "what", "when", "where", "who", "which", "how", "near", "like", "things", "thing", "some", "not", "never", "get", "got",
];

// Street types. "Cherry Lane" is one term; a street type alone never decides a match.
export const STREET_TYPES = ["road", "street", "lane", "drive", "avenue", "circle", "court", "boulevard", "way", "place", "terrace", "highway", "parkway"];

// Written forms read as one word, in the records and in the search.
export const TOKEN_ALIASES = {
  rd: "road", st: "street", ln: "lane", dr: "drive", ave: "avenue", av: "avenue", cir: "circle", ct: "court", blvd: "boulevard",
  pl: "place", ter: "terrace", hwy: "highway", pkwy: "parkway", twp: "township", n: "north", s: "south", e: "east", w: "west",
  streetlights: "streetlight", icy: "ice",
};

// Words the ending rules would get wrong ("parking" is not "park").
export const STEM_EXCEPTIONS = {
  parking: "parking", parked: "parking", building: "building", buildings: "building", hearing: "hearing", hearings: "hearing",
  planning: "planning", meeting: "meeting", meetings: "meeting", housing: "housing", zoning: "zoning", crossing: "crossing",
  crossings: "crossing", dwelling: "dwelling", dwellings: "dwelling", siding: "siding", landing: "landing", opening: "opening",
  morning: "morning", mornings: "morning", evening: "evening", evenings: "evening", during: "during", nothing: "nothing", ponding: "ponding",
  something: "something", everything: "everything", feet: "foot", leaves: "leaf", signed: "signed", signing: "signing", bus: "bus", gas: "gas", grass: "grass",
  branches: "branch", noisy: "noise", complain: "complaint", complained: "complaint", complaining: "complaint", complains: "complaint",
  muddy: "mud", flew: "fly", drove: "drive", driven: "drive", ran: "run", trash: "trash", refuse: "refuse",
};
