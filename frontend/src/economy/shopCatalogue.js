// What each place sells, at British prices in pounds: a world rule, like opening hours. Each item says how it is used:
// "keep" goes in the player's pocket, "drink" and "eat" are had on the spot and give comfort.
// `prop` is the shape held in the hand (see characters/handProps.js).

const item = (id, name, price, use, prop, comfort = 0, stock = 12) => ({ id, name, price, use, prop, comfort, stock });

const DRINKS = {
  tea: item('tea', 'a cup of tea', 2.5, 'drink', 'cup', 5, 16),
  coffee: item('coffee', 'a coffee', 3.2, 'drink', 'cup', 5, 16),
  lemonade: item('lemonade', 'a lemonade', 3.5, 'drink', 'glass', 5, 14),
  juice: item('juice', 'a glass of orange juice', 2.8, 'drink', 'glass', 4, 14),
  water: item('water', 'a bottle of water', 1.2, 'drink', 'bottle', 2, 24),
  fizzy: item('fizzy', 'a can of fizzy drink', 1.3, 'drink', 'can', 2, 24),
};
const FOOD = {
  cake: item('cake', 'a slice of cake', 3.5, 'eat', 'pastry', 6, 10),
  meal: item('meal', 'a hot meal', 12, 'eat', 'tray', 15, 12),
  chips: item('chips', 'fish and chips', 9.5, 'eat', 'tray', 15, 12),
  curry: item('curry', 'a curry', 11, 'eat', 'tray', 15, 10),
  crisps: item('crisps', 'a packet of crisps', 1.2, 'eat', 'bag', 3, 20),
  apple: item('apple', 'an apple', 0.6, 'eat', 'apple', 3, 24),
  banana: item('banana', 'a banana', 0.4, 'eat', 'banana', 3, 24),
  roll: item('roll', 'a sausage roll', 2.2, 'eat', 'roll', 6, 12),
  chocolate: item('chocolate', 'a chocolate bar', 1.2, 'eat', 'bar', 2, 20),
  snack: item('snack', 'a snack', 1.5, 'eat', 'bag', 6, 20),
};
const KEEP = {
  book: item('book', 'a paperback book', 9, 'keep', 'book'),
  record: item('record', 'a vinyl record', 22, 'keep', 'record', 0, 8),
  plasters: item('plasters', 'a pack of plasters', 3.2, 'keep', 'box'),
  painkillers: item('painkillers', 'a packet of painkillers', 2.5, 'keep', 'box'),
  bread: item('bread', 'a loaf of bread', 1.6, 'keep', 'loaf'),
  newspaper: item('newspaper', 'a newspaper', 1.8, 'keep', 'paper', 0, 20),
  torch: item('torch', 'a torch', 8, 'keep', 'torch', 0, 6),
  earphones: item('earphones', 'a pair of earphones', 15, 'keep', 'earphones', 0, 6),
  scarf: item('scarf', 'a scarf', 16, 'keep', 'cloth', 0, 6),
  sunglasses: item('sunglasses', 'a pair of sunglasses', 14, 'keep', 'glasses', 0, 6),
  comb: item('comb', 'a comb', 2, 'keep', 'comb', 0, 10),
  flowers: item('flowers', 'a bunch of flowers', 8, 'keep', 'flowers', 0, 10),
};

// Shops are told apart by their name; anything else sells snacks and drinks.
const SHOPS = [
  [/book/i, [KEEP.book, KEEP.newspaper]],
  [/record|music|vinyl/i, [KEEP.record]],
  [/pharmac|chemist/i, [KEEP.plasters, KEEP.painkillers, DRINKS.water]],
  [/baker/i, [FOOD.roll, KEEP.bread, FOOD.cake]],
  [/barber|hair/i, [KEEP.comb]],
  [/hardware|tool/i, [KEEP.torch]],
  [/electr|phone/i, [KEEP.earphones]],
  [/thread|cloth|fashion|wear|tailor/i, [KEEP.scarf]],
  [/florist|flower/i, [KEEP.flowers]],
  [/surf|beach/i, [KEEP.sunglasses, DRINKS.water]],
  [/corner|news|convenience/i, [KEEP.newspaper, FOOD.chocolate, DRINKS.fizzy, FOOD.crisps]],
];

export function catalogue(kind, name = '') {
  if (kind === 'cafe') return [DRINKS.tea, DRINKS.coffee, FOOD.cake];
  if (kind === 'pub') return [DRINKS.lemonade, DRINKS.juice, FOOD.crisps];
  if (kind === 'restaurant') {
    if (/chip|fish/i.test(name)) return [FOOD.chips, DRINKS.tea];
    if (/tandoori|curry|spice/i.test(name)) return [FOOD.curry, DRINKS.water];
    return [FOOD.meal, DRINKS.tea];
  }
  if (kind === 'market') return [FOOD.apple, FOOD.banana, DRINKS.water];
  if (kind === 'shop') return SHOPS.find(([pattern]) => pattern.test(name))?.[1] ?? [FOOD.snack, DRINKS.fizzy];
  return [];
}
