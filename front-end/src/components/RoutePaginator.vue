<script setup lang="ts">
import { watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import Paginator, { type PageState } from "primevue/paginator";

const props = withDefaults(defineProps<{ page: number; pageSize: number; totalRecords: number; queryKey?: string }>(), {
  queryKey: "page",
});
const route = useRoute();
const router = useRouter();
const layout = {
  "520px": "PrevPageLink CurrentPageReport NextPageLink",
  default: "FirstPageLink PrevPageLink PageLinks NextPageLink LastPageLink",
};

function location(page: number) {
  return { query: { ...route.query, [props.queryKey]: page === 1 ? undefined : page } };
}

function changePage(event: PageState) {
  const page = event.page + 1;
  if (page !== props.page) void router.push(location(page));
}

watch(() => [props.page, props.pageSize, props.totalRecords] as const, ([page, pageSize, total]) => {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (page > last) void router.replace(location(last));
}, { immediate: true });
</script>

<template>
  <Paginator
    v-if="totalRecords > pageSize"
    :first="(page - 1) * pageSize"
    :rows="pageSize"
    :total-records="totalRecords"
    :template="layout"
    current-page-report-template="{currentPage} / {totalPages}"
    aria-label="Pagination"
    @page="changePage"
  />
</template>
