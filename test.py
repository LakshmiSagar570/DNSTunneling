import sys
from functools import lru_cache

sys.setrecursionlimit(2000)
@lru_cache(maxsize=None)
def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)
print(fib(100))

# set recursion limit to 2000
