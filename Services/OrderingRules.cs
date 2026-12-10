using HomeFood.Contracts;

namespace HomeFood.Services;

public sealed record AppliedDishCustomization(
  string SpiceLevel,
  bool NoOnionGarlic,
  string AddOn,
  decimal AddOnPrice,
  string PortionSize,
  decimal PortionPrice,
  string? Note);

public sealed record CouponOffer(string Code, string Description);

public static class OrderingRules
{
  public const decimal StandardDeliveryFee = 50m;
  public const decimal FreeDeliveryThreshold = 500m;
  public const decimal LargeOrderOfferMinimum = 499m;
  public const decimal Save20Minimum = 299m;
  public const int EstimatedDeliveryMinutes = 35;
  public const int EstimatedPickupMinutes = 20;

  private static readonly HashSet<string> ServiceablePincodePrefixes = ["530", "531", "532", "533", "534"];
  private static readonly Dictionary<string, decimal> AddOnPrices = new(StringComparer.OrdinalIgnoreCase)
  {
    ["None"] = 0m,
    ["Extra chutney"] = 15m,
    ["Extra rice"] = 20m,
    ["Extra cheese"] = 30m,
  };
  private static readonly Dictionary<string, decimal> PortionPrices = new(StringComparer.OrdinalIgnoreCase)
  {
    ["Regular"] = 0m,
    ["Large"] = 45m,
  };
  private static readonly Dictionary<string, CouponOffer> Coupons = new(StringComparer.OrdinalIgnoreCase)
  {
    ["WELCOME10"] = new("WELCOME10", "10% off your first order, up to Rs. 75"),
    ["SAVE20"] = new("SAVE20", "Rs. 20 off orders of Rs. 299 or more"),
    ["KEEKOS50"] = new("KEEKOS50", "Rs. 50 off orders of Rs. 499 or more"),
    ["FRIEND50"] = new("FRIEND50", "Rs. 50 referral reward on orders of Rs. 499 or more"),
  };

  public static bool IsServiceablePincode(string? pincode) =>
    !string.IsNullOrWhiteSpace(pincode)
    && pincode.Length == 6
    && pincode.All(char.IsDigit)
    && ServiceablePincodePrefixes.Contains(pincode[..3]);

  public static bool IsKnownAddOn(string? addOn) =>
    AddOnPrices.ContainsKey(addOn?.Trim() ?? "None");

  public static bool IsKnownPortionSize(string? portionSize) =>
    PortionPrices.ContainsKey(portionSize?.Trim() ?? "Regular");

  public static bool IsKnownSpiceLevel(string? spiceLevel) =>
    spiceLevel?.Trim() is null or "" or "Mild" or "Medium" or "Hot";

  public static AppliedDishCustomization Normalize(DishCustomizationRequest? request)
  {
    var spiceLevel = IsKnownSpiceLevel(request?.SpiceLevel) && !string.IsNullOrWhiteSpace(request?.SpiceLevel)
      ? request!.SpiceLevel!.Trim()
      : "Medium";
    var addOn = IsKnownAddOn(request?.AddOn) && !string.IsNullOrWhiteSpace(request?.AddOn)
      ? request!.AddOn!.Trim()
      : "None";
    var portionSize = IsKnownPortionSize(request?.PortionSize) && !string.IsNullOrWhiteSpace(request?.PortionSize)
      ? request!.PortionSize!.Trim()
      : "Regular";
    var note = string.IsNullOrWhiteSpace(request?.Note) ? null : request!.Note!.Trim();

    return new AppliedDishCustomization(
      spiceLevel,
      request?.NoOnionGarlic ?? false,
      addOn,
      AddOnPrices[addOn],
      portionSize,
      PortionPrices[portionSize],
      note);
  }

  public static bool TryGetCoupon(string? couponCode, out CouponOffer? coupon)
  {
    var normalized = couponCode?.Trim().ToUpperInvariant();
    if (string.IsNullOrWhiteSpace(normalized))
    {
      coupon = null;
      return true;
    }

    return Coupons.TryGetValue(normalized, out coupon);
  }

  public static decimal CalculateDiscount(CouponOffer? coupon, decimal subtotal, bool isFirstOrder)
  {
    if (coupon is null) return 0m;

    return coupon.Code switch
    {
      "WELCOME10" when isFirstOrder => Math.Min(75m, Math.Round(subtotal * .10m, 2)),
      "SAVE20" when subtotal >= Save20Minimum => 20m,
      "KEEKOS50" or "FRIEND50" when subtotal >= LargeOrderOfferMinimum => 50m,
      _ => 0m,
    };
  }

  public static decimal DeliveryFeeFor(string fulfilmentType, decimal subtotal) =>
    fulfilmentType == "Delivery" && subtotal <= FreeDeliveryThreshold ? StandardDeliveryFee : 0m;

  public static (bool IsOpen, string Message, string Hours) GetRestaurantAvailability(DateTimeOffset nowUtc)
  {
    var indiaTimeZone = TimeZoneInfo.FindSystemTimeZoneById("India Standard Time");
    var local = TimeZoneInfo.ConvertTime(nowUtc, indiaTimeZone);
    var time = TimeOnly.FromDateTime(local.DateTime);
    var opensAt = new TimeOnly(9, 0);
    var closesAt = new TimeOnly(22, 0);
    var isOpen = time >= opensAt && time < closesAt;

    return (
      isOpen,
      isOpen ? "Open now — fresh orders are being accepted" : "Closed right now — schedule an order for our next opening",
      "Every day, 9:00 AM–10:00 PM");
  }

  public static IReadOnlyList<string> DeliverySlots =>
  [
    "As soon as possible (30–40 min)",
    "Today, 12:30 PM–1:00 PM",
    "Today, 1:00 PM–1:30 PM",
    "Today, 7:00 PM–7:30 PM",
    "Today, 7:30 PM–8:00 PM",
  ];
}
