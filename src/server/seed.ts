import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiWorkflowLogs,
  caseTimelineEvents,
  itemAnalyses,
  items,
  matches,
  notifications,
  profiles,
} from '../db/schema.ts';

export async function ensureDemoDatabaseSeeded() {
  const existingItems = await db.select({ id: items.id }).from(items).limit(1);
  if (existingItems.length > 0) return;

  console.log('Seeding initial FindIt AI detective demonstration records...');

  const [maya] = await db
    .insert(profiles)
    .values({
      uid: 'demo_finder_maya_lin',
      email: 'maya.lin@community.findit.local',
      fullName: 'Maya Lin',
      role: 'user',
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: { fullName: 'Maya Lin' },
    })
    .returning();

  const [liam] = await db
    .insert(profiles)
    .values({
      uid: 'demo_owner_liam_patel',
      email: 'liam.patel@community.findit.local',
      fullName: 'Liam Patel',
      role: 'user',
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: { fullName: 'Liam Patel' },
    })
    .returning();

  const [sofia] = await db
    .insert(profiles)
    .values({
      uid: 'demo_finder_sofia_reyes',
      email: 'sofia.reyes@community.findit.local',
      fullName: 'Sofia Reyes',
      role: 'user',
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: { fullName: 'Sofia Reyes' },
    })
    .returning();

  // 1. Showcase Pair: Lost Cognac Wallet <-> Found Dark Brown Leather Wallet
  const [lostWallet] = await db
    .insert(items)
    .values({
      reporterId: liam.id,
      reportType: 'lost',
      title: 'Cognac Brown Leather Bifold Wallet',
      category: 'Wallets/Purses',
      description:
        'Soft worn cognac leather bifold wallet with contrast edge stitching. Likely slipped out near Bean & Oak Cafe or the Central Station transit plaza.',
      color: 'Cognac Brown',
      brand: 'Bellroy',
      visibleFeatures: 'Scuffed top-right corner, tan contrast stitching along fold',
      privateDetails:
        'Contains a blue Metro Transit pass ending in 4821, a slightly bent Fitness Club keytag, and a small printed photo of a golden retriever inside the clear ID sleeve.',
      locationText: 'Central Station Transit Plaza',
      locationArea: 'Downtown District',
      latitude: 1.2903,
      longitude: 103.8519,
      incidentDate: '2026-12-07',
      incidentTime: '14:30',
      imageUrl: '/src/assets/images/demo_lost_wallet_1796879108331.jpg',
      status: 'matched',
      moderationStatus: 'approved',
      isDemo: true,
    })
    .returning();

  const [foundWallet] = await db
    .insert(items)
    .values({
      reporterId: maya.id,
      reportType: 'found',
      title: 'Weathered Brown Leather Bifold Wallet',
      category: 'Wallets/Purses',
      description:
        'Found resting on the stone bench outside Central Station bus bay 3. Handed over safely for verification—appears well-loved with cards still intact.',
      color: 'Dark Brown',
      brand: 'Bellroy',
      visibleFeatures: 'Weathered grain, stitched seam, visible blue card edge inside fold',
      privateDetails:
        'Inside holds a blue Metro Transit card ending in 4821, a green Fitness Club tag, and a photo of a golden retriever tucked in the clear window pocket.',
      locationText: 'Central Station Bus Bay 3 Bench',
      locationArea: 'Downtown District',
      latitude: 1.2908,
      longitude: 103.8524,
      incidentDate: '2026-12-07',
      incidentTime: '15:10',
      imageUrl: '/src/assets/images/demo_found_wallet_1796879108190.jpg',
      status: 'matched',
      moderationStatus: 'approved',
      isDemo: true,
    })
    .returning();

  await db.insert(itemAnalyses).values([
    {
      itemId: lostWallet.id,
      objectType: 'Leather bifold wallet',
      detectedCategory: 'Wallets/Purses',
      primaryColor: 'Cognac Brown',
      secondaryColors: ['Tan stitching'],
      visibleBrand: 'Unbranded / Not visible',
      shape: 'Rectangular folded bifold',
      distinctiveFeatures: ['Scuffed leather grain', 'Perimeter double stitching', 'Layered card slots'],
      confidence: 92,
      rawSummary: 'Worn cognac brown leather bifold wallet with visible corner wear and light contrast stitching.',
      modelUsed: 'gemini-4-hydrogen',
    },
    {
      itemId: foundWallet.id,
      objectType: 'Leather bifold wallet',
      detectedCategory: 'Wallets/Purses',
      primaryColor: 'Dark Brown',
      secondaryColors: ['Blue card edge', 'Cream paper edge'],
      visibleBrand: 'Unbranded / Not visible',
      shape: 'Rectangular folded bifold',
      distinctiveFeatures: ['Distressed leather surface', 'Perimeter stitching', 'Blue card visible at opening'],
      confidence: 94,
      rawSummary: 'Weathered brown leather bifold wallet on a stone bench with blue and dark cards visible inside.',
      modelUsed: 'gemini-4-hydrogen',
    },
  ]);

  const [walletMatch] = await db
    .insert(matches)
    .values({
      lostItemId: lostWallet.id,
      foundItemId: foundWallet.id,
      caseNumber: 'CASE-2026-0104',
      aiScore: 90,
      deterministicScore: 86,
      compatibilityScore: 88,
      matchingReasons: [
        'Both are weathered brown leather bifold wallets with matching perimeter stitching',
        'Reported within 40 minutes of each other around Central Station Downtown District',
        'Both reports specify Bellroy bifold silhouette and worn surface grain',
      ],
      differences: [
        'Lighting differs between indoor cafe table (cognac tone) and overcast outdoor bench (darker brown)',
      ],
      scoreBreakdown: {
        category: 25,
        color: 13,
        brand: 15,
        location: 20,
        date: 15,
        features: 8,
      },
      verificationStatus: 'pending',
      recoveryStatus: 'not_started',
      caseStatus: 'verification_required',
      isDemo: true,
    })
    .returning();

  await db.insert(caseTimelineEvents).values([
    {
      matchId: walletMatch.id,
      actorRole: 'agent',
      eventType: 'image_analyzed',
      title: 'Visual evidence catalogued for both wallet reports',
      description: 'Image Analysis Agent extracted leather grain, stitching, and card-slot silhouette without exposing private contents.',
    },
    {
      matchId: walletMatch.id,
      actorRole: 'agent',
      eventType: 'match_created',
      title: 'Case CASE-2026-0104 opened (88% compatibility)',
      description: 'Smart Matching Agent paired Lost & Found leather wallets within 100m of Central Station.',
    },
  ]);

  // Additional realistic public items for Browse Items
  await db.insert(items).values([
    {
      reporterId: sofia.id,
      reportType: 'found',
      title: 'Brass Keyring with Two Yale Keys & Coral Tag',
      category: 'Keys',
      description: 'Found near the City Library bike racks on Tuesday morning. Three keys total on a split brass ring.',
      color: 'Brass & Coral',
      brand: 'Yale',
      visibleFeatures: 'Two silver Yale keys, one small mailbox key, coral leather fob',
      privateDetails: 'Coral tag has engraved initials "M.K." on the reverse side and a tiny 4-digit locker number 219.',
      locationText: 'City Library East Entrance',
      locationArea: 'Midtown',
      incidentDate: '2026-12-08',
      incidentTime: '09:20',
      status: 'open',
      moderationStatus: 'approved',
    },
    {
      reporterId: liam.id,
      reportType: 'lost',
      title: 'Matte Navy Commuter Backpack 20L',
      category: 'Bags',
      description: 'Left on the overhead rack of Bus 14 heading toward Civic Center. Contains lecture notebooks.',
      color: 'Navy Blue',
      brand: 'Peak Design',
      visibleFeatures: 'Matte weatherproof fabric, silver side zipper pull',
      privateDetails: 'Inside front pocket contains a yellow sticky note with "Lab Bench 4B" and an enamel owl pin clipped inside.',
      locationText: 'Bus Route 14 Civic Center Stop',
      locationArea: 'Civic Center',
      incidentDate: '2026-12-08',
      incidentTime: '18:05',
      status: 'open',
      moderationStatus: 'approved',
    },
    {
      reporterId: maya.id,
      reportType: 'found',
      title: 'Wireless Noise-Cancelling Earbuds in Charcoal Case',
      category: 'Electronics',
      description: 'Picked up at Riverside Park Pavilion seating area after rain cleared.',
      color: 'Charcoal',
      brand: 'Sony',
      visibleFeatures: 'Matte charcoal charging case with slight scuff on lid',
      privateDetails: 'Inside the charging lid is a tiny holographic star sticker placed next to the left earbud well.',
      locationText: 'Riverside Park Pavilion',
      locationArea: 'Riverside',
      incidentDate: '2026-12-09',
      incidentTime: '11:45',
      status: 'open',
      moderationStatus: 'approved',
    },
    {
      reporterId: sofia.id,
      reportType: 'lost',
      title: 'Hardcover Sketchbook with Linen Spine',
      category: 'Books/Stationery',
      description: 'Left behind at Artisan Roasters patio table. Holds botanical ink studies.',
      color: 'Warm Ivory & Slate',
      brand: 'Leuchtturm1917',
      visibleFeatures: 'Elastic band closure, cloth bookmark ribbon',
      privateDetails: 'First page inside cover has an ink stamp reading "Studio North 2026" and a phone number hint.',
      locationText: 'Artisan Roasters Patio',
      locationArea: 'Arts Quarter',
      incidentDate: '2026-12-06',
      incidentTime: '16:00',
      status: 'open',
      moderationStatus: 'approved',
    },
  ]);

  await db.insert(aiWorkflowLogs).values([
    {
      agentName: 'ImageAnalysisAgent',
      itemId: lostWallet.id,
      status: 'completed',
      summary: 'Catalogued Lost Cognac Leather Bifold Wallet (92% confidence).',
    },
    {
      agentName: 'ImageAnalysisAgent',
      itemId: foundWallet.id,
      status: 'completed',
      summary: 'Catalogued Found Brown Leather Bifold Wallet (94% confidence).',
    },
    {
      agentName: 'SmartMatchingAgent',
      matchId: walletMatch.id,
      status: 'matched',
      summary: 'Opened CASE-2026-0104 (88% compatibility) between Central Station wallet reports.',
    },
  ]);

  await db.insert(notifications).values({
    userId: maya.id,
    matchId: walletMatch.id,
    itemId: foundWallet.id,
    type: 'match_found',
    title: 'Potential match opened for Found Wallet',
    message: 'Case CASE-2026-0104 (88% compatibility) was opened with a matching lost report.',
  });
}

export async function createInteractiveDemoWalletCaseForUser(userId: string) {
  // Finds Maya's demo found wallet and creates a fresh Lost Wallet owned by the current logged-in user
  // plus a live match CASE so the user can test Verification -> Handover -> Recovery end-to-end!
  const [maya] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.uid, 'demo_finder_maya_lin'))
    .limit(1);

  if (!maya) {
    await ensureDemoDatabaseSeeded();
  }

  const [finder] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.uid, 'demo_finder_maya_lin'))
    .limit(1);

  if (!finder) throw new Error('Demo finder profile unavailable.');

  // Create a dedicated found wallet clone if needed so the user's demo run is isolated and repeatable
  const [demoFound] = await db
    .insert(items)
    .values({
      reporterId: finder.id,
      reportType: 'found',
      title: 'Brown Leather Bifold Wallet (Demo Finder)',
      category: 'Wallets/Purses',
      description:
        'Found on the stone bench outside Central Station bus bay 3. Contains transit card and keepsake photo inside.',
      color: 'Dark Brown',
      brand: 'Bellroy',
      visibleFeatures: 'Weathered leather grain, contrast seam stitching, blue card edge peeking inside',
      privateDetails:
        'Contains a blue Metro Transit pass ending in 4821, a green Fitness Club keytag, and a small photo of a golden retriever inside the clear ID slot.',
      locationText: 'Central Station Bus Bay 3',
      locationArea: 'Downtown District',
      latitude: 1.2908,
      longitude: 103.8524,
      incidentDate: '2026-12-09',
      incidentTime: '15:15',
      imageUrl: '/src/assets/images/demo_found_wallet_1796879108190.jpg',
      status: 'matched',
      moderationStatus: 'approved',
      isDemo: true,
    })
    .returning();

  const [demoLost] = await db
    .insert(items)
    .values({
      reporterId: userId,
      reportType: 'lost',
      title: 'My Cognac Leather Bifold Wallet (Demo)',
      category: 'Wallets/Purses',
      description:
        'Lost near Central Station after grabbing coffee. Soft brown leather bifold with stitched edges.',
      color: 'Cognac Brown',
      brand: 'Bellroy',
      visibleFeatures: 'Scuffed corner, contrast stitching along fold',
      privateDetails:
        'Inside is a blue Metro Transit pass ending in 4821, a Fitness Club keytag, and a keepsake photo of a golden retriever.',
      locationText: 'Central Station Cafe Plaza',
      locationArea: 'Downtown District',
      latitude: 1.2903,
      longitude: 103.8519,
      incidentDate: '2026-12-09',
      incidentTime: '14:25',
      imageUrl: '/src/assets/images/demo_lost_wallet_1796879108331.jpg',
      status: 'matched',
      moderationStatus: 'approved',
      isDemo: true,
    })
    .returning();

  const caseNum = `CASE-DEMO-${Math.floor(1000 + Math.random() * 9000)}`;
  const [match] = await db
    .insert(matches)
    .values({
      lostItemId: demoLost.id,
      foundItemId: demoFound.id,
      caseNumber: caseNum,
      aiScore: 91,
      deterministicScore: 87,
      compatibilityScore: 89,
      matchingReasons: [
        'Matching Bellroy leather bifold construction and contrast seam stitching',
        'Lost and found within 50 minutes around Central Station Downtown District',
        'Visual color & wear pattern align under outdoor vs indoor lighting',
      ],
      differences: [
        'Indoor warm wood background makes leather appear slightly lighter cognac than outdoor shade',
      ],
      scoreBreakdown: {
        category: 25,
        color: 13,
        brand: 15,
        location: 20,
        date: 15,
        features: 9,
      },
      verificationStatus: 'pending',
      recoveryStatus: 'not_started',
      caseStatus: 'verification_required',
      isDemo: true,
    })
    .returning();

  await db.insert(caseTimelineEvents).values({
    matchId: match.id,
    actorId: userId,
    actorRole: 'agent',
    eventType: 'match_created',
    title: `Interactive Demo Case ${caseNum} ready (89% compatibility)`,
    description:
      'Hint for answering private verification clues: Blue Metro Transit pass (4821), Fitness Club keytag, and a golden retriever photo inside.',
  });

  await db.insert(notifications).values({
    userId,
    matchId: match.id,
    itemId: demoLost.id,
    type: 'match_found',
    title: `Demo Case ${caseNum}: 89% Wallet Match Ready`,
    message:
      'Open this case to answer private verification clues, test finder/admin approval, schedule a safe handover, and close the case.',
  });

  return match;
}
