import type { OrganKey } from './types.ts';

export const ORGANS: Record<OrganKey, { label: string; criteria: string[] }> = {
  lower_chest: { label: 'Lower chest', criteria: ['lung bases: consolidation, nodules, atelectasis', 'pleural effusion', 'pericardial effusion'] },
  liver: { label: 'Liver', criteria: ['size and contour', 'focal lesions', 'attenuation (fatty change)', 'intrahepatic biliary dilatation'] },
  gallbladder: { label: 'Gallbladder and bile ducts', criteria: ['gallbladder present', 'wall thickening', 'stones', 'bile duct dilatation'] },
  pancreas: { label: 'Pancreas', criteria: ['size', 'ductal dilatation', 'mass', 'peripancreatic stranding'] },
  spleen: { label: 'Spleen', criteria: ['size', 'focal lesions'] },
  adrenals: { label: 'Adrenal glands', criteria: ['nodules', 'enlargement'] },
  kidneys: { label: 'Kidneys and ureters', criteria: ['enhancement symmetry', 'hydronephrosis', 'stones', 'focal lesions'] },
  bladder: { label: 'Urinary bladder', criteria: ['wall thickening', 'stones', 'mass'] },
  reproductive: { label: 'Reproductive organs (uterus and ovaries, or prostate and seminal vesicles)', criteria: ['enlargement', 'mass'] },
  bowel: { label: 'Bowel and appendix', criteria: ['obstruction or dilatation', 'wall thickening', 'inflammatory stranding', 'appendix'] },
  peritoneum: { label: 'Peritoneum and retroperitoneum', criteria: ['free air', 'free fluid', 'collections', 'lymphadenopathy'] },
  vessels: { label: 'Vessels', criteria: ['aorta caliber and aneurysm', 'inferior vena cava', 'major branch vessels'] },
  abdominal_wall: { label: 'Abdominal wall', criteria: ['hernia', 'mass', 'collection'] },
  bones: { label: 'Bones', criteria: ['fractures', 'suspicious lesions'] },
  other: { label: 'Other incidental finding', criteria: [] },
};
