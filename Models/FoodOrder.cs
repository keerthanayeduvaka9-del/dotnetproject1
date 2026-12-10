namespace HomeFood.Models;

public sealed class FoodOrder
{
  public int Id { get; set; }

  public int UserId { get; set; }
  public AppUser? User { get; set; }

  public string CustomerName { get; set; } = string.Empty;
  public string Phone { get; set; } = string.Empty;
  public string DeliveryAddress { get; set; } = string.Empty;
  public string Pincode { get; set; } = string.Empty;
  public string DeliveryType { get; set; } = string.Empty;
  public string? SpecialInstructions { get; set; }
  public decimal Total { get; set; }
  public string Status { get; set; } = "Placed";
  public DateTimeOffset CreatedUtc { get; set; }

  public List<FoodOrderItem> Items { get; set; } = [];
  public OrderCheckoutDetails? CheckoutDetails { get; set; }
  public List<OrderStatusUpdate> StatusUpdates { get; set; } = [];
  public List<OrderItemCustomization> ItemCustomizations { get; set; } = [];
  public OrderReview? Review { get; set; }
}

public sealed class FoodOrderItem
{
  public int Id { get; set; }

  public int OrderId { get; set; }
  public FoodOrder? Order { get; set; }

  public string ProductId { get; set; } = string.Empty;
  public string ProductName { get; set; } = string.Empty;
  public decimal UnitPrice { get; set; }
  public int Quantity { get; set; }
  public decimal LineTotal { get; set; }
}

public sealed class OrderCheckoutDetails
{
  public int OrderId { get; set; }
  public FoodOrder? Order { get; set; }

  public string FulfilmentType { get; set; } = "Delivery";
  public string PaymentMethod { get; set; } = "Cash on delivery";
  public string ScheduleMode { get; set; } = "Now";
  public DateTimeOffset? ScheduledForUtc { get; set; }
  public string? DeliverySlot { get; set; }
  public string? CouponCode { get; set; }
  public decimal Subtotal { get; set; }
  public decimal DeliveryFee { get; set; }
  public decimal Discount { get; set; }
  public DateTimeOffset? EstimatedArrivalUtc { get; set; }
}

public sealed class OrderStatusUpdate
{
  public int Id { get; set; }
  public int OrderId { get; set; }
  public FoodOrder? Order { get; set; }
  public string Status { get; set; } = "Confirmed";
  public string? Note { get; set; }
  public DateTimeOffset UpdatedUtc { get; set; }
}

public sealed class OrderItemCustomization
{
  public int Id { get; set; }
  public int OrderId { get; set; }
  public FoodOrder? Order { get; set; }
  public string ProductId { get; set; } = string.Empty;
  public string SpiceLevel { get; set; } = "Medium";
  public bool NoOnionGarlic { get; set; }
  public string AddOn { get; set; } = "None";
  public decimal AddOnPrice { get; set; }
  public string PortionSize { get; set; } = "Regular";
  public decimal PortionPrice { get; set; }
  public string? Note { get; set; }
}

public sealed class SavedAddress
{
  public int Id { get; set; }
  public int UserId { get; set; }
  public AppUser? User { get; set; }
  public string Label { get; set; } = "Home";
  public string Address { get; set; } = string.Empty;
  public string Pincode { get; set; } = string.Empty;
  public string DeliveryType { get; set; } = "Home";
  public string? RecipientName { get; set; }
  public string? Phone { get; set; }
  public bool IsDefault { get; set; }
  public DateTimeOffset UpdatedUtc { get; set; }
}

public sealed class UserFavourite
{
  public int Id { get; set; }
  public int UserId { get; set; }
  public AppUser? User { get; set; }
  public string ProductId { get; set; } = string.Empty;
  public DateTimeOffset CreatedUtc { get; set; }
}

public sealed class OrderReview
{
  public int Id { get; set; }
  public int OrderId { get; set; }
  public FoodOrder? Order { get; set; }
  public int Rating { get; set; }
  public string? Comment { get; set; }
  public DateTimeOffset CreatedUtc { get; set; }
  public DateTimeOffset UpdatedUtc { get; set; }
}
