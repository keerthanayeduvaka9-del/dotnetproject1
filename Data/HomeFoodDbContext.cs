using HomeFood.Models;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace HomeFood.Data;

public sealed class HomeFoodDbContext(DbContextOptions<HomeFoodDbContext> options) : DbContext(options), IDataProtectionKeyContext
{
  public DbSet<AppUser> Users => Set<AppUser>();
  public DbSet<GoogleIdentity> GoogleIdentities => Set<GoogleIdentity>();
  public DbSet<FacebookIdentity> FacebookIdentities => Set<FacebookIdentity>();
  public DbSet<FoodOrder> Orders => Set<FoodOrder>();
  public DbSet<FoodOrderItem> OrderItems => Set<FoodOrderItem>();
  public DbSet<OrderCheckoutDetails> OrderCheckoutDetails => Set<OrderCheckoutDetails>();
  public DbSet<OrderStatusUpdate> OrderStatusUpdates => Set<OrderStatusUpdate>();
  public DbSet<OrderItemCustomization> OrderItemCustomizations => Set<OrderItemCustomization>();
  public DbSet<SavedAddress> SavedAddresses => Set<SavedAddress>();
  public DbSet<UserFavourite> UserFavourites => Set<UserFavourite>();
  public DbSet<OrderReview> OrderReviews => Set<OrderReview>();
  public DbSet<PasswordResetOtp> PasswordResetOtps => Set<PasswordResetOtp>();
  public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

  protected override void OnModelCreating(ModelBuilder modelBuilder)
  {
    modelBuilder.Entity<DataProtectionKey>().ToTable("DataProtectionKeys");

    var user = modelBuilder.Entity<AppUser>();
    user.HasIndex(account => account.NormalizedIdentifier).IsUnique();
    user.Property(account => account.DisplayName).HasMaxLength(100).IsRequired();
    user.Property(account => account.Identifier).HasMaxLength(254).IsRequired();
    user.Property(account => account.NormalizedIdentifier).HasMaxLength(270).IsRequired();
    user.Property(account => account.PasswordHash).HasMaxLength(512).IsRequired();

    var googleIdentity = modelBuilder.Entity<GoogleIdentity>();
    googleIdentity.ToTable("GoogleIdentities");
    googleIdentity.HasKey(identity => identity.Subject);
    googleIdentity.Property(identity => identity.Subject).HasMaxLength(255).UseCollation("utf8mb4_bin");
    googleIdentity.HasIndex(identity => identity.UserId).IsUnique();
    googleIdentity.HasOne(identity => identity.User).WithMany().HasForeignKey(identity => identity.UserId).OnDelete(DeleteBehavior.Cascade);

    var facebookIdentity = modelBuilder.Entity<FacebookIdentity>();
    facebookIdentity.ToTable("FacebookIdentities");
    facebookIdentity.HasKey(identity => identity.Subject);
    facebookIdentity.Property(identity => identity.Subject).HasMaxLength(255).UseCollation("utf8mb4_bin");
    facebookIdentity.HasIndex(identity => identity.UserId).IsUnique();
    facebookIdentity.HasOne(identity => identity.User).WithMany().HasForeignKey(identity => identity.UserId).OnDelete(DeleteBehavior.Cascade);

    var passwordResetOtp = modelBuilder.Entity<PasswordResetOtp>();
    passwordResetOtp.ToTable("PasswordResetOtps");
    passwordResetOtp.HasIndex(item => new { item.UserId, item.ExpiresUtc });
    passwordResetOtp.Property(item => item.CodeHash).HasMaxLength(512).IsRequired();
    passwordResetOtp.Property(item => item.FailedAttempts).HasDefaultValue(0);
    passwordResetOtp.HasOne(item => item.User)
      .WithMany()
      .HasForeignKey(item => item.UserId)
      .OnDelete(DeleteBehavior.Cascade);

    var order = modelBuilder.Entity<FoodOrder>();
    order.ToTable("Orders");
    order.HasIndex(item => new { item.UserId, item.CreatedUtc });
    order.Property(item => item.CustomerName).HasMaxLength(100).IsRequired();
    order.Property(item => item.Phone).HasMaxLength(20).IsRequired();
    order.Property(item => item.DeliveryAddress).HasMaxLength(500).IsRequired();
    order.Property(item => item.Pincode).HasMaxLength(6).IsRequired();
    order.Property(item => item.DeliveryType).HasMaxLength(20).IsRequired();
    order.Property(item => item.SpecialInstructions).HasMaxLength(500);
    order.Property(item => item.Status).HasMaxLength(32).IsRequired();
    order.Property(item => item.Total).HasColumnType("decimal(10,2)");
    order.HasOne(item => item.User)
      .WithMany()
      .HasForeignKey(item => item.UserId)
      .OnDelete(DeleteBehavior.Restrict);

    var orderItem = modelBuilder.Entity<FoodOrderItem>();
    orderItem.ToTable("OrderItems");
    orderItem.HasIndex(item => item.OrderId);
    orderItem.Property(item => item.ProductId).HasMaxLength(100).IsRequired();
    orderItem.Property(item => item.ProductName).HasMaxLength(150).IsRequired();
    orderItem.Property(item => item.UnitPrice).HasColumnType("decimal(10,2)");
    orderItem.Property(item => item.LineTotal).HasColumnType("decimal(10,2)");
    orderItem.HasOne(item => item.Order)
      .WithMany(order => order.Items)
      .HasForeignKey(item => item.OrderId)
      .OnDelete(DeleteBehavior.Cascade);

    var checkoutDetails = modelBuilder.Entity<OrderCheckoutDetails>();
    checkoutDetails.ToTable("OrderCheckoutDetails");
    checkoutDetails.HasKey(item => item.OrderId);
    checkoutDetails.Property(item => item.FulfilmentType).HasMaxLength(20).IsRequired();
    checkoutDetails.Property(item => item.PaymentMethod).HasMaxLength(30).IsRequired();
    checkoutDetails.Property(item => item.ScheduleMode).HasMaxLength(20).IsRequired();
    checkoutDetails.Property(item => item.DeliverySlot).HasMaxLength(100);
    checkoutDetails.Property(item => item.CouponCode).HasMaxLength(40);
    checkoutDetails.Property(item => item.Subtotal).HasColumnType("decimal(10,2)");
    checkoutDetails.Property(item => item.DeliveryFee).HasColumnType("decimal(10,2)");
    checkoutDetails.Property(item => item.Discount).HasColumnType("decimal(10,2)");
    checkoutDetails.HasOne(item => item.Order)
      .WithOne(order => order.CheckoutDetails)
      .HasForeignKey<OrderCheckoutDetails>(item => item.OrderId)
      .OnDelete(DeleteBehavior.Cascade);

    var statusUpdate = modelBuilder.Entity<OrderStatusUpdate>();
    statusUpdate.ToTable("OrderStatusUpdates");
    statusUpdate.HasIndex(item => new { item.OrderId, item.UpdatedUtc });
    statusUpdate.Property(item => item.Status).HasMaxLength(40).IsRequired();
    statusUpdate.Property(item => item.Note).HasMaxLength(250);
    statusUpdate.HasOne(item => item.Order)
      .WithMany(order => order.StatusUpdates)
      .HasForeignKey(item => item.OrderId)
      .OnDelete(DeleteBehavior.Cascade);

    var itemCustomization = modelBuilder.Entity<OrderItemCustomization>();
    itemCustomization.ToTable("OrderItemCustomizations");
    itemCustomization.HasIndex(item => new { item.OrderId, item.ProductId });
    itemCustomization.Property(item => item.ProductId).HasMaxLength(100).IsRequired();
    itemCustomization.Property(item => item.SpiceLevel).HasMaxLength(20).IsRequired();
    itemCustomization.Property(item => item.AddOn).HasMaxLength(50).IsRequired();
    itemCustomization.Property(item => item.AddOnPrice).HasColumnType("decimal(10,2)");
    itemCustomization.Property(item => item.PortionSize).HasMaxLength(20).IsRequired();
    itemCustomization.Property(item => item.PortionPrice).HasColumnType("decimal(10,2)");
    itemCustomization.Property(item => item.Note).HasMaxLength(180);
    itemCustomization.HasOne(item => item.Order)
      .WithMany(order => order.ItemCustomizations)
      .HasForeignKey(item => item.OrderId)
      .OnDelete(DeleteBehavior.Cascade);

    var savedAddress = modelBuilder.Entity<SavedAddress>();
    savedAddress.ToTable("SavedAddresses");
    savedAddress.HasIndex(item => new { item.UserId, item.Label }).IsUnique();
    savedAddress.Property(item => item.Label).HasMaxLength(30).IsRequired();
    savedAddress.Property(item => item.Address).HasMaxLength(500).IsRequired();
    savedAddress.Property(item => item.Pincode).HasMaxLength(6).IsRequired();
    savedAddress.Property(item => item.DeliveryType).HasMaxLength(20).IsRequired();
    savedAddress.Property(item => item.RecipientName).HasMaxLength(100);
    savedAddress.Property(item => item.Phone).HasMaxLength(10);
    savedAddress.HasOne(item => item.User)
      .WithMany()
      .HasForeignKey(item => item.UserId)
      .OnDelete(DeleteBehavior.Cascade);

    var favourite = modelBuilder.Entity<UserFavourite>();
    favourite.ToTable("UserFavourites");
    favourite.HasIndex(item => new { item.UserId, item.ProductId }).IsUnique();
    favourite.Property(item => item.ProductId).HasMaxLength(100).IsRequired();
    favourite.HasOne(item => item.User)
      .WithMany()
      .HasForeignKey(item => item.UserId)
      .OnDelete(DeleteBehavior.Cascade);

    var review = modelBuilder.Entity<OrderReview>();
    review.ToTable("OrderReviews");
    review.HasIndex(item => item.OrderId).IsUnique();
    review.Property(item => item.Comment).HasMaxLength(300);
    review.HasOne(item => item.Order)
      .WithOne(order => order.Review)
      .HasForeignKey<OrderReview>(item => item.OrderId)
      .OnDelete(DeleteBehavior.Cascade);
  }
}
