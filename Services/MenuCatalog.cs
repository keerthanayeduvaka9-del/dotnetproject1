namespace HomeFood.Services;

public sealed record MenuCatalogItem(
  string Id,
  string Name,
  decimal Price,
  int PreparationMinutes = 25,
  bool IsAvailable = true);

public static class MenuCatalog
{
  private static readonly IReadOnlyDictionary<string, MenuCatalogItem> Items =
    new Dictionary<string, MenuCatalogItem>(StringComparer.OrdinalIgnoreCase)
    {
      ["masala-dosa"] = new("masala-dosa", "Masala Dosa", 120m),
      ["idli-plate"] = new("idli-plate", "Idli Plate", 80m),
      ["telugu-full-meals"] = new("telugu-full-meals", "Telugu Full Meals", 180m),
      ["gulab-jamun"] = new("gulab-jamun", "Gulab Jamun", 90m),
      ["semiya-payasam"] = new("semiya-payasam", "Semiya Payasam", 95m),
      ["bellam-paramannam"] = new("bellam-paramannam", "Bellam Paramannam", 110m),
      ["paneer-garden-pizza"] = new("paneer-garden-pizza", "Paneer Garden Pizza", 249m),
      ["classic-veg-burger"] = new("classic-veg-burger", "Classic Veg Burger", 159m),
      ["mango-mint-cooler"] = new("mango-mint-cooler", "Mango Mint Cooler", 130m),
      ["watermelon-basil-splash"] = new("watermelon-basil-splash", "Watermelon Basil Splash", 140m),
      ["lemon-ginger-fizz"] = new("lemon-ginger-fizz", "Lemon Ginger Fizz", 125m),
    };

  public static bool TryGet(string? productId, out MenuCatalogItem item) =>
    Items.TryGetValue(productId?.Trim() ?? string.Empty, out item!);

  public static IReadOnlyCollection<MenuCatalogItem> All => Items.Values.ToArray();
}
