export const RULES = {
  handSize: 7, mercyLimit: 25, minPlayers: 2, maxPlayers: 10,
  stacking: true, sevenSwaps: true, zeroPasses: true,
  drawValue: { '+2': 2, '+4': 4, w4r: 4, w6: 6, w10: 10 } as Record<string, number>,
  perColor: { '0': 2, '1': 2, '2': 2, '3': 2, '4': 2, '5': 2, '6': 2, '7': 2, '8': 2, '9': 2,
    skip: 3, all: 2, rev: 3, '+2': 3, '+4': 2, disc: 3 } as Record<string, number>,
  wilds: { w4r: 8, w6: 4, w10: 4, roul: 8 } as Record<string, number>,
};
