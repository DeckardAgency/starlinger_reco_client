import { Component, ChangeDetectionStrategy, signal, computed, inject, OnInit } from '@angular/core';
import { RouterModule, ActivatedRoute } from '@angular/router';
import { IconComponent } from '@app/ui-kit/atoms/icon/icon.component';

/** An order created by the checkout that led here. */
interface PlacedOrder {
  number: string;
  /** Missing when the page is opened from a link without order ids. */
  id: number | null;
}

@Component({
  selector: 'app-order-success',
  standalone: true,
  imports: [RouterModule, IconComponent],
  templateUrl: './order-success.component.html',
  styleUrls: ['./order-success.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrderSuccessComponent implements OnInit {
  private route = inject(ActivatedRoute);

  /** One order for a regular checkout; one per customer for an agent checkout. */
  orders = signal<PlacedOrder[]>([]);
  /** Shared reference of an agent checkout that created several orders. */
  checkoutReference = signal<string | null>(null);
  isMultiOrder = computed(() => this.orders().length > 1);

  /** Detail page of the order when exactly one was placed, otherwise the order list. */
  ordersLink = computed(() => {
    const orders = this.orders();
    return orders.length === 1 && orders[0].id !== null
      ? ['/customer/orders', orders[0].id]
      : ['/customer/orders'];
  });

  ngOnInit(): void {
    // Regular checkout: ?orderNumber=...&orderId=...
    // Agent checkout: ?orderNumbers=A,B&orderIds=1,2&checkoutReference=CHK-...
    const params = this.route.snapshot.queryParamMap;
    const numbers = this.splitList(params.get('orderNumbers') ?? params.get('orderNumber'));
    const ids = this.splitList(params.get('orderIds') ?? params.get('orderId'));

    this.orders.set(numbers.map((number, index) => ({ number, id: this.toOrderId(ids[index]) })));
    this.checkoutReference.set(params.get('checkoutReference'));
  }

  private splitList(value: string | null): string[] {
    return (value ?? '')
      .split(',')
      .map(part => part.trim())
      .filter(part => part.length > 0);
  }

  /** Query parameters are user-editable: accept positive integers only. */
  private toOrderId(value: string | undefined): number | null {
    return value !== undefined && /^[1-9]\d*$/.test(value) ? Number(value) : null;
  }
}
