from collections import defaultdict

from app.services.nutrition import ZERO, aggregate, decimal, present, scale


def packing_list(trip, presentation=True):
    """Expand historical recipe snapshots, never today's recipe/library composition."""
    grouped = {}
    for day in trip.days:
        for meal in day.meals:
            for item in meal.items:
                snapshot = item.nutrition_snapshot
                ingredients = snapshot.get('ingredients') or [{
                    'food_id': item.food_id, 'name': snapshot['name'], 'category': snapshot.get('category'),
                    'grams_per_100g': '100', 'per100': snapshot['per100'], 'serving_g': snapshot.get('serving_g')}]
                for ingredient in ingredients:
                    quantity = item.quantity_g * decimal(ingredient['grams_per_100g']) / 100
                    key = (ingredient['food_id'], ingredient['name'])
                    if key not in grouped:
                        grouped[key] = {'food_id': key[0], 'name': key[1], 'category': ingredient.get('category'),
                            'quantity_g': ZERO, 'packaging_g': ZERO, 'rows': [], 'allocations': defaultdict(lambda: ZERO),
                            'serving_g': decimal(ingredient.get('serving_g'))}
                    row = grouped[key]
                    row['quantity_g'] += quantity
                    row['packaging_g'] += item.packaging_g * decimal(ingredient['grams_per_100g']) / 100
                    row['rows'].append(scale(ingredient['per100'], quantity))
                    row['allocations'][(day.day_number, meal.meal_type)] += quantity
                    if row['serving_g'] != decimal(ingredient.get('serving_g')):
                        row['serving_g'] = None
    result = []
    for row in sorted(grouped.values(), key=lambda row: row['name'].lower()):
        nutrition = aggregate(row.pop('rows'))
        row['servings'] = row['quantity_g'] / row['serving_g'] if row['serving_g'] else None
        row['kcal_per_g'] = nutrition['kcal'] / row['quantity_g'] if row['quantity_g'] and nutrition['kcal'] is not None else None
        allocations = row.pop('allocations')
        row['meal_allocation'] = [{'day_number': day, 'meal_type': meal, 'quantity_g': grams}
                                  for (day, meal), grams in allocations.items()]
        row['allocation_text'] = '; '.join(f'Day {day} {meal}: {grams.normalize()} g' for (day, meal), grams in allocations.items())
        row.update(nutrition)
        result.append(row)
    return present(result) if presentation else result


def food_analytics(trip):
    rows = packing_list(trip, presentation=False)
    categories = defaultdict(list)
    for row in rows:
        categories[row['category'] or 'Uncategorized'].append(row)
    return present({'density_scatter': rows, 'by_category': [
        {'category': category, 'edible_g': sum((r['quantity_g'] for r in values), ZERO),
         **aggregate(values)} for category, values in categories.items()]})
